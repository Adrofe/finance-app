package es.triana.company.investments.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;

import es.triana.company.investments.model.api.ExposureOverviewBucketDTO;
import es.triana.company.investments.model.api.ExposureOverviewDTO;
import es.triana.company.investments.model.db.AssetClass;
import es.triana.company.investments.model.db.Investment;
import es.triana.company.investments.model.db.InvestmentCountryCatalog;
import es.triana.company.investments.model.db.InvestmentInstrument;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure.Dimension;
import es.triana.company.investments.model.db.InvestmentRegionCatalog;
import es.triana.company.investments.model.db.InvestmentSectorCatalog;
import es.triana.company.investments.repository.InvestmentCountryCatalogRepository;
import es.triana.company.investments.repository.InvestmentInstrumentExposureRepository;
import es.triana.company.investments.repository.InvestmentRegionCatalogRepository;
import es.triana.company.investments.repository.InvestmentRepository;
import es.triana.company.investments.repository.InvestmentSectorCatalogRepository;
import es.triana.company.investments.service.ExposureTaxonomy.Bucket;
import es.triana.company.investments.service.exception.InvestmentValidationException;

/**
 * Splits the value of the portfolio by asset class, region, sector and kind of market.
 *
 * <p>Only asset classes are over the whole portfolio. Gold has no region and bonds have no sector, so
 * each of the other splits leaves out the money for which it makes no sense, unless asked for all.
 * What is counted and cannot be placed is unclassified.
 */
@Service
public class ExposureOverviewService {

    static final String UNCLASSIFIED = "UNCLASSIFIED";

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
    private static final Set<AssetClass> WITH_REGION = EnumSet.of(AssetClass.EQUITY, AssetClass.FIXED_INCOME);
    private static final Set<AssetClass> WITH_SECTOR = EnumSet.of(AssetClass.EQUITY);

    private final InvestmentRepository investmentRepository;
    private final InvestmentInstrumentExposureRepository investmentInstrumentExposureRepository;
    private final InvestmentCountryCatalogRepository investmentCountryCatalogRepository;
    private final InvestmentRegionCatalogRepository investmentRegionCatalogRepository;
    private final InvestmentSectorCatalogRepository investmentSectorCatalogRepository;

    public ExposureOverviewService(
            InvestmentRepository investmentRepository,
            InvestmentInstrumentExposureRepository investmentInstrumentExposureRepository,
            InvestmentCountryCatalogRepository investmentCountryCatalogRepository,
            InvestmentRegionCatalogRepository investmentRegionCatalogRepository,
            InvestmentSectorCatalogRepository investmentSectorCatalogRepository) {
        this.investmentRepository = investmentRepository;
        this.investmentInstrumentExposureRepository = investmentInstrumentExposureRepository;
        this.investmentCountryCatalogRepository = investmentCountryCatalogRepository;
        this.investmentRegionCatalogRepository = investmentRegionCatalogRepository;
        this.investmentSectorCatalogRepository = investmentSectorCatalogRepository;
    }

    public ExposureOverviewDTO getOverview(Long tenantId, List<String> typeCodes, boolean includeAll) {
        validateTenant(tenantId);
        Set<String> normalizedTypeCodes = normalizeTypeCodes(typeCodes);

        List<Investment> positions = investmentRepository.findByTenantIdOrderByUpdatedAtDescIdDesc(tenantId).stream()
                .filter(this::hasActiveQuantity)
                .filter(item -> resolveCurrentValue(item).signum() > 0)
                .filter(item -> matchesTypeFilter(item, normalizedTypeCodes))
                .toList();
        BigDecimal total = positions.stream().map(this::resolveCurrentValue).reduce(BigDecimal.ZERO, BigDecimal::add);

        List<Long> instrumentIds = positions.stream().map(Investment::getInstrumentId).distinct().toList();
        Map<Long, List<InvestmentInstrumentExposure>> exposuresByInstrument = instrumentIds.isEmpty()
                ? Map.of()
                : investmentInstrumentExposureRepository.findAllWithBucketsByInstrumentIdIn(instrumentIds).stream()
                        .filter(row -> row.getWeightPct() != null && row.getWeightPct().signum() > 0)
                        .collect(Collectors.groupingBy(item -> item.getInstrument().getId()));
        Catalogs catalogs = new Catalogs(
                byId(investmentCountryCatalogRepository.findAll(), InvestmentCountryCatalog::getId),
                byId(investmentRegionCatalogRepository.findAll(), InvestmentRegionCatalog::getId),
                byId(investmentSectorCatalogRepository.findAll(), InvestmentSectorCatalog::getId));

        Function<Investment, Map<AssetClass, BigDecimal>> classes =
                position -> assetClassesOf(position, exposuresByInstrument);
        Function<Investment, BigDecimal> everything = position -> HUNDRED;
        Function<Investment, BigDecimal> withRegion =
                includeAll ? everything : position -> shareOf(classes.apply(position), WITH_REGION);
        Function<Investment, BigDecimal> withSector =
                includeAll ? everything : position -> shareOf(classes.apply(position), WITH_SECTOR);

        Split assetClasses = split(positions, everything, position -> classes.apply(position).entrySet().stream()
                .collect(Collectors.toMap(entry -> new Slice(entry.getKey().name(), entry.getKey().label()),
                        Map.Entry::getValue, BigDecimal::add, LinkedHashMap::new)));
        Split regions = split(positions, withRegion,
                position -> weightsOf(position, Dimension.REGION, withRegion, exposuresByInstrument, catalogs));
        Split sectors = split(positions, withSector,
                position -> weightsOf(position, Dimension.SECTOR, withSector, exposuresByInstrument, catalogs));
        Split marketRegimes = split(positions, withSector,
                position -> weightsOf(position, Dimension.MARKET_REGIME, withSector, exposuresByInstrument, catalogs));

        return ExposureOverviewDTO.builder()
                .totalCurrentValue(total.setScale(2, RoundingMode.HALF_UP))
                .appliedTypeCodes(new ArrayList<>(normalizedTypeCodes))
                .assetClasses(assetClasses.buckets())
                .regions(regions.buckets())
                .regionsBase(regions.base())
                .sectors(sectors.buckets())
                .sectorsBase(sectors.base())
                .marketRegimes(marketRegimes.buckets())
                .marketRegimesBase(marketRegimes.base())
                .build();
    }

    /**
     * What the position is invested in. Without a breakdown of its own, stocks and crypto are known by
     * their type, and an asset with a sector holds stocks. An empty result means unknown.
     */
    private Map<AssetClass, BigDecimal> assetClassesOf(
            Investment position,
            Map<Long, List<InvestmentInstrumentExposure>> exposuresByInstrument) {
        List<InvestmentInstrumentExposure> rows = exposuresByInstrument.getOrDefault(position.getInstrumentId(), List.of());
        Map<AssetClass, BigDecimal> weights = new LinkedHashMap<>();
        rows.stream()
                .filter(row -> row.getDimension() == Dimension.ASSET_CLASS && row.getAssetClass() != null)
                .forEach(row -> weights.merge(row.getAssetClass(), row.getWeightPct(), BigDecimal::add));
        if (!weights.isEmpty()) {
            return weights;
        }

        String type = position.getType() == null || position.getType().getCode() == null
                ? ""
                : position.getType().getCode().trim().toUpperCase(Locale.ROOT);
        if (type.equals("CRYPTO")) {
            return Map.of(AssetClass.CRYPTO, HUNDRED);
        }
        boolean hasSector = rows.stream().anyMatch(row -> row.getDimension() == Dimension.SECTOR)
                || (position.getInstrument() != null && position.getInstrument().getSectorId() != null);
        return type.equals("STOCK") || hasSector ? Map.of(AssetClass.EQUITY, HUNDRED) : Map.of();
    }

    /** Percentage of a position that a split is about: all but what is known to be something else. */
    private BigDecimal shareOf(Map<AssetClass, BigDecimal> classes, Set<AssetClass> wanted) {
        BigDecimal others = classes.entrySet().stream()
                .filter(entry -> !wanted.contains(entry.getKey()))
                .map(Map.Entry::getValue)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return HUNDRED.subtract(others).max(BigDecimal.ZERO);
    }

    private Split split(
            List<Investment> positions,
            Function<Investment, BigDecimal> shares,
            Function<Investment, Map<Slice, BigDecimal>> weightsOfPosition) {
        Map<Slice, BigDecimal> values = new LinkedHashMap<>();
        BigDecimal placed = BigDecimal.ZERO;
        BigDecimal base = BigDecimal.ZERO;

        for (Investment position : positions) {
            BigDecimal share = shares.apply(position);
            if (share.signum() <= 0) {
                continue;
            }
            BigDecimal counted = resolveCurrentValue(position).multiply(share).divide(HUNDRED, 10, RoundingMode.HALF_UP);
            base = base.add(counted);

            Map<Slice, BigDecimal> weights = weightsOfPosition.apply(position);
            BigDecimal sum = weights.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            for (Map.Entry<Slice, BigDecimal> weight : weights.entrySet()) {
                // Never more than what is counted of the position, even if its rows were typed wrong
                BigDecimal value = sum.compareTo(share) > 0
                        ? counted.multiply(weight.getValue()).divide(sum, 10, RoundingMode.HALF_UP)
                        : resolveCurrentValue(position).multiply(weight.getValue()).divide(HUNDRED, 10, RoundingMode.HALF_UP);
                values.merge(weight.getKey(), value, BigDecimal::add);
                placed = placed.add(value);
            }
        }
        BigDecimal roundedBase = base.setScale(2, RoundingMode.HALF_UP);
        if (values.isEmpty() && roundedBase.signum() <= 0) {
            return new Split(List.of(), roundedBase);
        }

        BigDecimal total = base;
        List<ExposureOverviewBucketDTO> result = values.entrySet().stream()
                .map(entry -> toBucket(entry.getKey(), entry.getValue(), total))
                .sorted(Comparator.comparing(ExposureOverviewBucketDTO::getCurrentValue).reversed())
                .collect(Collectors.toCollection(ArrayList::new));
        ExposureOverviewBucketDTO rest = toBucket(new Slice(UNCLASSIFIED, "Sin clasificar"), base.subtract(placed), base);
        if (rest.getSharePct().signum() > 0) {
            result.add(rest);
        }
        return new Split(result, roundedBase);
    }

    /** Percentages of the position in each slice: from its own breakdown or, without one, all that counts in the slice of the instrument. */
    private Map<Slice, BigDecimal> weightsOf(
            Investment position,
            Dimension dimension,
            Function<Investment, BigDecimal> shares,
            Map<Long, List<InvestmentInstrumentExposure>> exposuresByInstrument,
            Catalogs catalogs) {
        Map<Slice, BigDecimal> weights = new LinkedHashMap<>();
        for (InvestmentInstrumentExposure row : exposuresByInstrument.getOrDefault(position.getInstrumentId(), List.of())) {
            if (row.getDimension() == dimension) {
                sliceOf(row).ifPresent(slice -> weights.merge(slice, row.getWeightPct(), BigDecimal::add));
            }
        }
        if (weights.isEmpty() && position.getInstrument() != null) {
            sliceOf(position.getInstrument(), dimension, catalogs).ifPresent(slice -> weights.put(slice, shares.apply(position)));
        }
        return weights;
    }

    private Optional<Slice> sliceOf(InvestmentInstrumentExposure row) {
        return switch (row.getDimension()) {
            case REGION -> row.getRegion() == null ? Optional.empty() : regionSlice(row.getRegion());
            case SECTOR -> row.getSector() == null ? Optional.empty()
                    : Optional.of(slice(ExposureTaxonomy.SECTORS, row.getSector().getCode(), row.getSector().getName()));
            case MARKET_REGIME -> row.getMarketRegime() == null ? Optional.empty()
                    : Optional.of(slice(ExposureTaxonomy.MARKET_REGIMES, row.getMarketRegime().getCode(), row.getMarketRegime().getName()));
            case COUNTRY, INDUSTRY, ASSET_CLASS -> Optional.empty();
        };
    }

    private Optional<Slice> sliceOf(InvestmentInstrument instrument, Dimension dimension, Catalogs catalogs) {
        InvestmentCountryCatalog country = find(catalogs.countries(), instrument.getCountryId());
        String countryCode = country == null ? null : country.getCode();
        return switch (dimension) {
            case REGION -> {
                InvestmentRegionCatalog region = find(catalogs.regions(), instrument.getRegionId());
                yield (region == null ? Optional.<Slice>empty() : regionSlice(region))
                        .or(() -> ExposureTaxonomy.regionOfCountry(countryCode).map(this::slice));
            }
            case SECTOR -> Optional.ofNullable(find(catalogs.sectors(), instrument.getSectorId()))
                    .map(sector -> slice(ExposureTaxonomy.SECTORS, sector.getCode(), sector.getName()));
            case MARKET_REGIME -> ExposureTaxonomy.marketRegimeOfCountry(countryCode).map(this::slice);
            case COUNTRY, INDUSTRY, ASSET_CLASS -> Optional.empty();
        };
    }

    private Optional<Slice> regionSlice(InvestmentRegionCatalog region) {
        // "Mercado Emergente" is not an area: counting it here would count the same money twice
        return ExposureTaxonomy.find(ExposureTaxonomy.MARKET_REGIMES, region.getCode(), region.getName()).isPresent()
                ? Optional.empty()
                : Optional.of(slice(ExposureTaxonomy.REGIONS, region.getCode(), region.getName()));
    }

    /** A name that is in no bucket, such as one made up by the user, is a slice of its own. */
    private Slice slice(List<Bucket> buckets, String code, String name) {
        return ExposureTaxonomy.find(buckets, code, name).map(this::slice).orElseGet(() -> new Slice(code, name));
    }

    private Slice slice(Bucket bucket) {
        return new Slice(bucket.code(), bucket.name());
    }

    private ExposureOverviewBucketDTO toBucket(Slice slice, BigDecimal value, BigDecimal total) {
        return ExposureOverviewBucketDTO.builder()
                .code(slice.code())
                .name(slice.name())
                .currentValue(value.setScale(2, RoundingMode.HALF_UP))
                .sharePct(value.multiply(HUNDRED).divide(total, 2, RoundingMode.HALF_UP))
                .build();
    }

    private void validateTenant(Long tenantId) {
        if (tenantId == null || tenantId <= 0) {
            throw new InvestmentValidationException("tenantId is required and must be > 0");
        }
    }

    private Set<String> normalizeTypeCodes(List<String> typeCodes) {
        if (typeCodes == null) {
            return Set.of();
        }
        return typeCodes.stream()
                .filter(code -> code != null && !code.isBlank())
                .map(code -> code.trim().toUpperCase(Locale.ROOT))
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    private boolean matchesTypeFilter(Investment investment, Set<String> typeCodes) {
        if (typeCodes.isEmpty()) {
            return true;
        }
        if (investment.getType() == null || investment.getType().getCode() == null) {
            return false;
        }
        return typeCodes.contains(investment.getType().getCode().trim().toUpperCase(Locale.ROOT));
    }

    private boolean hasActiveQuantity(Investment investment) {
        return investment.getQuantity() != null && investment.getQuantity().signum() > 0;
    }

    private BigDecimal resolveCurrentValue(Investment investment) {
        if (investment.getCurrentValueCalculated() != null) {
            return investment.getCurrentValueCalculated();
        }
        if (investment.getCurrentValueManual() != null) {
            return investment.getCurrentValueManual();
        }
        return BigDecimal.ZERO;
    }

    private static <T> Map<Long, T> byId(List<T> rows, Function<T, Long> id) {
        return rows.stream().collect(Collectors.toMap(id, Function.identity()));
    }

    private static <T> T find(Map<Long, T> rows, Long id) {
        return id == null ? null : rows.get(id);
    }

    private record Slice(String code, String name) {
    }

    private record Split(List<ExposureOverviewBucketDTO> buckets, BigDecimal base) {
    }

    private record Catalogs(
            Map<Long, InvestmentCountryCatalog> countries,
            Map<Long, InvestmentRegionCatalog> regions,
            Map<Long, InvestmentSectorCatalog> sectors) {
    }
}
