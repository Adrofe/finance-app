package es.triana.company.investments.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collection;
import java.util.EnumSet;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import es.triana.company.investments.client.FinectExposureClient;
import es.triana.company.investments.model.api.ExposureRefreshResultDTO;
import es.triana.company.investments.model.api.ExposureSuggestionDTO;
import es.triana.company.investments.model.api.InvestmentInstrumentExposureDTO;
import es.triana.company.investments.model.db.AssetClass;
import es.triana.company.investments.model.db.InvestmentInstrument;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure.Dimension;
import es.triana.company.investments.model.db.InvestmentMarketRegimeCatalog;
import es.triana.company.investments.model.db.InvestmentRegionAlias;
import es.triana.company.investments.model.db.InvestmentRegionCatalog;
import es.triana.company.investments.model.db.InvestmentSectorCatalog;
import es.triana.company.investments.repository.InvestmentInstrumentExposureRepository;
import es.triana.company.investments.repository.InvestmentInstrumentRepository;
import es.triana.company.investments.repository.InvestmentMarketRegimeCatalogRepository;
import es.triana.company.investments.repository.InvestmentRegionAliasRepository;
import es.triana.company.investments.repository.InvestmentRegionCatalogRepository;
import es.triana.company.investments.repository.InvestmentSectorCatalogRepository;
import es.triana.company.investments.repository.InvestmentTypeCatalogRepository;
import es.triana.company.investments.service.ExposureTaxonomy.Bucket;

@Service
public class ExposureRefreshService {

    private static final Logger LOG = LoggerFactory.getLogger(ExposureRefreshService.class);
    private static final Set<String> COMPOUND_TYPE_CODES = Set.of("ETF", "FUND");
    /** Finect's own row for what it could not place. It is left out, so it shows as unclassified. */
    private static final String NOT_CLASSIFIED = ExposureTaxonomy.normalize("No Clasificado");

    private final InvestmentInstrumentRepository investmentInstrumentRepository;
    private final InvestmentTypeCatalogRepository investmentTypeCatalogRepository;
    private final InvestmentInstrumentExposureRepository investmentInstrumentExposureRepository;
    private final InvestmentRegionAliasRepository regionAliasRepository;
    private final InvestmentRegionCatalogRepository regionCatalogRepository;
    private final InvestmentSectorCatalogRepository sectorCatalogRepository;
    private final InvestmentMarketRegimeCatalogRepository marketRegimeCatalogRepository;
    private final FinectExposureClient finectExposureClient;

    public ExposureRefreshService(
            InvestmentInstrumentRepository investmentInstrumentRepository,
            InvestmentTypeCatalogRepository investmentTypeCatalogRepository,
            InvestmentInstrumentExposureRepository investmentInstrumentExposureRepository,
            InvestmentRegionAliasRepository regionAliasRepository,
            InvestmentRegionCatalogRepository regionCatalogRepository,
            InvestmentSectorCatalogRepository sectorCatalogRepository,
            InvestmentMarketRegimeCatalogRepository marketRegimeCatalogRepository,
            FinectExposureClient finectExposureClient) {
        this.investmentInstrumentRepository = investmentInstrumentRepository;
        this.investmentTypeCatalogRepository = investmentTypeCatalogRepository;
        this.investmentInstrumentExposureRepository = investmentInstrumentExposureRepository;
        this.regionAliasRepository = regionAliasRepository;
        this.regionCatalogRepository = regionCatalogRepository;
        this.sectorCatalogRepository = sectorCatalogRepository;
        this.marketRegimeCatalogRepository = marketRegimeCatalogRepository;
        this.finectExposureClient = finectExposureClient;
    }

    @Transactional
    public ExposureRefreshResultDTO refreshCompoundExposuresNow() {
        Map<String, InvestmentRegionCatalog> regionAliases = regionAliasRepository.findAll().stream()
                .collect(Collectors.toMap(InvestmentRegionAlias::getNormalizedSourceName, InvestmentRegionAlias::getRegion,
                        (left, right) -> left));
        CatalogRows<InvestmentRegionCatalog> regions = new CatalogRows<>(regionCatalogRepository,
                InvestmentRegionCatalog::getId, InvestmentRegionCatalog::getCode, InvestmentRegionCatalog::getName,
                (code, name) -> InvestmentRegionCatalog.builder().code(code).name(name).build());
        CatalogRows<InvestmentSectorCatalog> sectors = new CatalogRows<>(sectorCatalogRepository,
                InvestmentSectorCatalog::getId, InvestmentSectorCatalog::getCode, InvestmentSectorCatalog::getName,
                (code, name) -> InvestmentSectorCatalog.builder().code(code).name(name).build());
        CatalogRows<InvestmentMarketRegimeCatalog> marketRegimes = new CatalogRows<>(marketRegimeCatalogRepository,
                InvestmentMarketRegimeCatalog::getId, InvestmentMarketRegimeCatalog::getCode, InvestmentMarketRegimeCatalog::getName,
                (code, name) -> InvestmentMarketRegimeCatalog.builder().code(code).name(name).build());

        int updatedExposures = 0;
        int skippedNoData = 0;
        List<Long> updatedIds = new ArrayList<>();
        Map<String, Integer> unknownRegions = new TreeMap<>();
        Map<String, Integer> unknownSectors = new TreeMap<>();

        for (InvestmentInstrument instrument : loadCompoundInstruments()) {
            // One row per bucket: several areas of Finect belong to the same region
            Map<String, InvestmentInstrumentExposure> rows = new LinkedHashMap<>();

            for (InvestmentInstrumentExposureDTO item : finectExposureClient.fetchExposures(instrument)) {
                if (item.getDimension() == Dimension.ASSET_CLASS) {
                    addTo(rows, instrument, Dimension.ASSET_CLASS, item.getAssetClass().name(), item.getWeightPct())
                            .setAssetClass(item.getAssetClass());
                    continue;
                }

                String source = item.getBucketName();
                if (ExposureTaxonomy.normalize(source).equals(NOT_CLASSIFIED)) {
                    continue;
                }
                if (item.getDimension() == Dimension.SECTOR) {
                    Optional<Bucket> sector = ExposureTaxonomy.find(ExposureTaxonomy.SECTORS, source);
                    if (sector.isPresent()) {
                        addTo(rows, instrument, Dimension.SECTOR, sector.get().code(), item.getWeightPct())
                                .setSector(sectors.rowFor(sector.get()));
                    } else {
                        unknownSectors.merge(source, 1, Integer::sum);
                    }
                    continue;
                }

                // The block of regions also splits the whole fund into developed and emerging markets
                Optional<Bucket> marketRegime = ExposureTaxonomy.find(ExposureTaxonomy.MARKET_REGIMES, source);
                if (marketRegime.isPresent()) {
                    addTo(rows, instrument, Dimension.MARKET_REGIME, marketRegime.get().code(), item.getWeightPct())
                            .setMarketRegime(marketRegimes.rowFor(marketRegime.get()));
                    continue;
                }

                InvestmentRegionCatalog alias = regionAliases.get(ExposureTaxonomy.normalize(source));
                Optional<Bucket> region = ExposureTaxonomy.find(ExposureTaxonomy.REGIONS, source)
                        .or(() -> alias == null ? Optional.empty()
                                : ExposureTaxonomy.find(ExposureTaxonomy.REGIONS, alias.getCode(), alias.getName()));
                if (region.isPresent()) {
                    addTo(rows, instrument, Dimension.REGION, region.get().code(), item.getWeightPct())
                            .setRegion(regions.rowFor(region.get()));
                } else if (alias != null) {
                    addTo(rows, instrument, Dimension.REGION, "ALIAS:" + alias.getId(), item.getWeightPct()).setRegion(alias);
                } else {
                    unknownRegions.merge(source, 1, Integer::sum);
                }
            }

            if (rows.isEmpty()) {
                skippedNoData++;
                continue;
            }

            // What Finect does not bring, such as countries typed by hand, stays as it is
            Set<Dimension> replaced = rows.values().stream()
                    .map(InvestmentInstrumentExposure::getDimension)
                    .collect(Collectors.toCollection(() -> EnumSet.noneOf(Dimension.class)));
            replaced.addAll(meaninglessDimensions(rows.values()));
            investmentInstrumentExposureRepository.deleteByInstrumentIdAndDimensionIn(instrument.getId(), replaced);
            rows.values().forEach(row -> row.setWeightPct(row.getWeightPct().setScale(4, RoundingMode.HALF_UP)));
            investmentInstrumentExposureRepository.saveAll(rows.values());
            updatedExposures += rows.size();
            updatedIds.add(instrument.getId());
        }

        if (!unknownRegions.isEmpty() || !unknownSectors.isEmpty()) {
            LOG.warn("Finect names that are in no bucket of the exposure: regions={} sectors={}", unknownRegions, unknownSectors);
        }
        LOG.info("Finect exposures refreshed: instruments={} rows={} withoutData={}",
                updatedIds.size(), updatedExposures, skippedNoData);

        return ExposureRefreshResultDTO.builder()
                .updatedInstruments(updatedIds.size())
                .updatedExposures(updatedExposures)
                .skippedNoData(skippedNoData)
                .instrumentIds(updatedIds)
                .mode("finect")
                .suggestedRegions(toSuggestions(unknownRegions))
                .unknownSectors(toSuggestions(unknownSectors))
                .build();
    }

    /** Gold has no region and bonds have no sector: whatever was stored about that is wrong. */
    private Set<Dimension> meaninglessDimensions(Collection<InvestmentInstrumentExposure> rows) {
        Set<AssetClass> classes = rows.stream()
                .map(InvestmentInstrumentExposure::getAssetClass)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (classes.isEmpty() || classes.contains(AssetClass.EQUITY)) {
            return Set.of();
        }
        return classes.contains(AssetClass.FIXED_INCOME)
                ? Set.of(Dimension.SECTOR, Dimension.MARKET_REGIME)
                : Set.of(Dimension.SECTOR, Dimension.MARKET_REGIME, Dimension.REGION);
    }

    @Scheduled(cron = "${investments.exposures.auto-refresh-cron:0 0 3 * * *}")
    @Transactional
    public void scheduledExposureRefresh() {
        LOG.info("Scheduled Finect exposure refresh triggered");
        refreshCompoundExposuresNow();
    }

    private List<InvestmentInstrument> loadCompoundInstruments() {
        Map<Long, String> typeCodeById = investmentTypeCatalogRepository.findAll().stream()
                .collect(Collectors.toMap(item -> item.getId(), item -> item.getCode(), (a, b) -> a));

        return investmentInstrumentRepository.findAllByOrderByNameAsc().stream()
                .filter(instrument -> {
                    String typeCode = typeCodeById.get(instrument.getTypeId());
                    return typeCode != null && COMPOUND_TYPE_CODES.contains(typeCode.trim().toUpperCase(Locale.ROOT));
                })
                .toList();
    }

    private InvestmentInstrumentExposure addTo(Map<String, InvestmentInstrumentExposure> rows, InvestmentInstrument instrument,
            Dimension dimension, String bucketKey, BigDecimal weight) {
        InvestmentInstrumentExposure row = rows.computeIfAbsent(dimension + ":" + bucketKey, key -> InvestmentInstrumentExposure.builder()
                .instrument(instrument)
                .dimension(dimension)
                .weightPct(BigDecimal.ZERO)
                .build());
        row.setWeightPct(row.getWeightPct().add(weight));
        return row;
    }

    private List<ExposureSuggestionDTO> toSuggestions(Map<String, Integer> names) {
        return names.entrySet().stream()
                .map(entry -> ExposureSuggestionDTO.builder().name(entry.getKey()).occurrences(entry.getValue()).build())
                .toList();
    }

    /** Finds the catalog row of a bucket, whatever name it was given, and creates it when there is none. */
    private static final class CatalogRows<T> {
        private final JpaRepository<T, Long> repository;
        private final Function<T, String> code;
        private final Function<T, String> name;
        private final BiFunction<String, String, T> factory;
        private final List<T> rows;
        private final Map<String, T> rowByBucket = new LinkedHashMap<>();

        CatalogRows(JpaRepository<T, Long> repository, Function<T, Long> id, Function<T, String> code,
                Function<T, String> name, BiFunction<String, String, T> factory) {
            this.repository = repository;
            this.code = code;
            this.name = name;
            this.factory = factory;
            this.rows = repository.findAll().stream().sorted(Comparator.comparing(id)).toList();
        }

        T rowFor(Bucket bucket) {
            return rowByBucket.computeIfAbsent(bucket.code(), key -> rows.stream()
                    .filter(row -> bucket.code().equalsIgnoreCase(code.apply(row)))
                    .findFirst()
                    .or(() -> rows.stream()
                            .filter(row -> bucket.isCalled(code.apply(row)) || bucket.isCalled(name.apply(row)))
                            .findFirst())
                    .orElseGet(() -> repository.save(factory.apply(bucket.code(), bucket.name()))));
        }
    }
}
