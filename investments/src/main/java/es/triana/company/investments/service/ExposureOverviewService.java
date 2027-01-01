package es.triana.company.investments.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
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
 * Splits the value of the portfolio by region, sector and kind of market. Each split covers the whole
 * portfolio: what cannot be placed (bonds, cash, gold, or assets without data) is unclassified.
 */
@Service
public class ExposureOverviewService {

    static final String UNCLASSIFIED = "UNCLASSIFIED";

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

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

    public ExposureOverviewDTO getOverview(Long tenantId, List<String> typeCodes) {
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

        return ExposureOverviewDTO.builder()
                .totalCurrentValue(total.setScale(2, RoundingMode.HALF_UP))
                .appliedTypeCodes(new ArrayList<>(normalizedTypeCodes))
                .regions(split(positions, total, Dimension.REGION, exposuresByInstrument, catalogs))
                .sectors(split(positions, total, Dimension.SECTOR, exposuresByInstrument, catalogs))
                .marketRegimes(split(positions, total, Dimension.MARKET_REGIME, exposuresByInstrument, catalogs))
                .build();
    }

    private List<ExposureOverviewBucketDTO> split(
            List<Investment> positions,
            BigDecimal total,
            Dimension dimension,
            Map<Long, List<InvestmentInstrumentExposure>> exposuresByInstrument,
            Catalogs catalogs) {
        Map<Slice, BigDecimal> values = new LinkedHashMap<>();
        BigDecimal placed = BigDecimal.ZERO;

        for (Investment position : positions) {
            Map<Slice, BigDecimal> weights = weightsOf(position, dimension, exposuresByInstrument, catalogs);
            BigDecimal sum = weights.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            // A fund never counts for more than what it is worth, even if its rows were typed wrong
            BigDecimal base = sum.max(HUNDRED);
            for (Map.Entry<Slice, BigDecimal> weight : weights.entrySet()) {
                BigDecimal value = resolveCurrentValue(position)
                        .multiply(weight.getValue())
                        .divide(base, 10, RoundingMode.HALF_UP);
                values.merge(weight.getKey(), value, BigDecimal::add);
                placed = placed.add(value);
            }
        }
        if (values.isEmpty()) {
            return List.of();
        }

        List<ExposureOverviewBucketDTO> result = values.entrySet().stream()
                .map(entry -> toBucket(entry.getKey(), entry.getValue(), total))
                .sorted(Comparator.comparing(ExposureOverviewBucketDTO::getCurrentValue).reversed())
                .collect(Collectors.toCollection(ArrayList::new));
        ExposureOverviewBucketDTO rest = toBucket(new Slice(UNCLASSIFIED, "Sin clasificar"), total.subtract(placed), total);
        if (rest.getSharePct().signum() > 0) {
            result.add(rest);
        }
        return result;
    }

    /** Percentages of the position in each slice: from its own breakdown or, without one, all in the slice of the instrument. */
    private Map<Slice, BigDecimal> weightsOf(
            Investment position,
            Dimension dimension,
            Map<Long, List<InvestmentInstrumentExposure>> exposuresByInstrument,
            Catalogs catalogs) {
        Map<Slice, BigDecimal> weights = new LinkedHashMap<>();
        for (InvestmentInstrumentExposure row : exposuresByInstrument.getOrDefault(position.getInstrumentId(), List.of())) {
            if (row.getDimension() == dimension) {
                sliceOf(row).ifPresent(slice -> weights.merge(slice, row.getWeightPct(), BigDecimal::add));
            }
        }
        if (weights.isEmpty() && position.getInstrument() != null) {
            sliceOf(position.getInstrument(), dimension, catalogs).ifPresent(slice -> weights.put(slice, HUNDRED));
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
            case COUNTRY, INDUSTRY -> Optional.empty();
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
            case COUNTRY, INDUSTRY -> Optional.empty();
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

    private record Catalogs(
            Map<Long, InvestmentCountryCatalog> countries,
            Map<Long, InvestmentRegionCatalog> regions,
            Map<Long, InvestmentSectorCatalog> sectors) {
    }
}
