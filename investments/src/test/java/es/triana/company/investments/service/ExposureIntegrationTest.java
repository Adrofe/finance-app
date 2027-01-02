package es.triana.company.investments.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

import es.triana.company.investments.client.EcbExchangeRateClient;
import es.triana.company.investments.client.FinectExposureClient;
import es.triana.company.investments.client.MarketPriceClient;
import es.triana.company.investments.model.api.ExposureOverviewBucketDTO;
import es.triana.company.investments.model.api.ExposureSuggestionDTO;
import es.triana.company.investments.model.api.InvestmentInstrumentExposureDTO;
import es.triana.company.investments.model.db.AssetClass;
import es.triana.company.investments.model.db.Investment;
import es.triana.company.investments.model.db.InvestmentCountryCatalog;
import es.triana.company.investments.model.db.InvestmentInstrument;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure;
import es.triana.company.investments.model.db.InvestmentInstrumentExposure.Dimension;
import es.triana.company.investments.model.db.InvestmentRegionCatalog;
import es.triana.company.investments.model.db.InvestmentSectorCatalog;
import es.triana.company.investments.model.db.InvestmentTypeCatalog;
import es.triana.company.investments.repository.InvestmentCountryCatalogRepository;
import es.triana.company.investments.repository.InvestmentInstrumentExposureRepository;
import es.triana.company.investments.repository.InvestmentInstrumentRepository;
import es.triana.company.investments.repository.InvestmentRegionCatalogRepository;
import es.triana.company.investments.repository.InvestmentRepository;
import es.triana.company.investments.repository.InvestmentSectorCatalogRepository;
import es.triana.company.investments.repository.InvestmentTypeCatalogRepository;
import es.triana.company.investments.service.exception.InvestmentValidationException;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:exposure-test;MODE=PostgreSQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE;INIT=CREATE SCHEMA IF NOT EXISTS investments",
        "spring.jpa.properties.hibernate.default_schema=investments"
})
@Transactional
class ExposureIntegrationTest {

    private static final Long TENANT = 77L;

    @Autowired private ExposureRefreshService refreshService;
    @Autowired private ExposureOverviewService overviewService;
    @Autowired private InvestmentCatalogService catalogService;
    @Autowired private InvestmentTypeCatalogRepository types;
    @Autowired private InvestmentInstrumentRepository instruments;
    @Autowired private InvestmentRepository investments;
    @Autowired private InvestmentInstrumentExposureRepository exposures;
    @Autowired private InvestmentCountryCatalogRepository countries;
    @Autowired private InvestmentRegionCatalogRepository regions;
    @Autowired private InvestmentSectorCatalogRepository sectors;
    @MockitoBean private FinectExposureClient finect;
    @MockitoBean private EcbExchangeRateClient ecb;
    @MockitoBean private MarketPriceClient marketPrices;
    @MockitoBean private JwtDecoder jwtDecoder;

    private Long etfType;
    private Long stockType;

    @BeforeEach
    void createTypes() {
        etfType = typeId("ETF");
        stockType = typeId("STOCK");
    }

    @Test
    void mergesTheNamesOfFinectIntoOneRowPerBucketOfTheExistingCatalog() {
        // A catalog as it ends up when it is filled in by hand
        Long unitedStates = region("ESTADOS_UNIDOS", "Estados Unidos");
        Long europe = region("EU", "Europa");
        Long technology = sector("INFORMATION_TECHNOLOGY", "Information Technology");
        InvestmentInstrument etf = instrument(etfType, "MSCI World");
        typedByHand(etf, Dimension.SECTOR, technology, "50");
        typedByHand(etf, Dimension.COUNTRY, country("US"), "70");
        finectReturns(
                row(Dimension.REGION, "Estados Unidos", "72"), row(Dimension.REGION, "Canadá", "3"),
                row(Dimension.REGION, "Zona Euro", "8"), row(Dimension.REGION, "Europa (ex-Zona Euro)", "4"),
                row(Dimension.REGION, "Reino Unido", "3"), row(Dimension.REGION, "Japón", "6"),
                row(Dimension.REGION, "País Desarrollado", "99"), row(Dimension.REGION, "Mercado Emergente", "1"),
                row(Dimension.REGION, "No Clasificado", "1"), row(Dimension.REGION, "Atlántida", "1"),
                row(Dimension.SECTOR, "Technology", "28"), row(Dimension.SECTOR, "Healthcare", "10"),
                classRow(AssetClass.EQUITY, "99"));

        var result = refreshService.refreshCompoundExposuresNow();

        assertThat(result.getSuggestedRegions()).extracting(ExposureSuggestionDTO::getName).containsExactly("Atlántida");
        assertThat(rowsOf(etf)).containsExactlyInAnyOrder(
                "REGION Norteamérica 75", "REGION Europa 15", "REGION Asia 6",
                "MARKET_REGIME Mercados desarrollados 99", "MARKET_REGIME Mercados emergentes 1",
                "SECTOR Information Technology 28", "SECTOR Salud 10",
                "ASSET_CLASS EQUITY 99",
                "COUNTRY US 70");
        assertThat(exposures.findAll()).filteredOn(item -> item.getDimension() == Dimension.REGION)
                .extracting(item -> item.getRegion().getId()).contains(europe).doesNotContain(unitedStates);

        long catalogSize = regions.count() + sectors.count();
        refreshService.refreshCompoundExposuresNow();
        assertThat(rowsOf(etf)).hasSize(9);
        assertThat(regions.count() + sectors.count()).isEqualTo(catalogSize);
    }

    @Test
    void keepsWhatItHadWhenFinectGivesNothing() {
        InvestmentInstrument etf = instrument(etfType, "MSCI World");
        typedByHand(etf, Dimension.SECTOR, sector("TECH", "Tech"), "50");
        finectReturns();

        assertThat(refreshService.refreshCompoundExposuresNow().getSkippedNoData()).isEqualTo(1);
        assertThat(rowsOf(etf)).containsExactly("SECTOR Tech 50");
    }

    @Test
    void addsUpTheWholePortfolioWithoutRepeatingNames() {
        InvestmentInstrument mixed = instrument(etfType, "Mixto");
        typedByHand(mixed, Dimension.REGION, region("NORTH_AMERICA", "Norteamérica"), "40");
        typedByHand(mixed, Dimension.REGION, region("MERCADO_EMERGENTE", "Mercado Emergente"), "60");
        typedByHand(mixed, Dimension.SECTOR, sector("TECNOLOGIA", "Tecnología"), "45");
        position(mixed, "1000");
        InvestmentInstrument apple = instrument(stockType, "Apple");
        apple.setRegionId(region("ESTADOS_UNIDOS", "Estados Unidos"));
        apple.setSectorId(sector("TECHNOLOGY", "Technology"));
        position(apple, "300");
        InvestmentInstrument iberdrola = instrument(stockType, "Iberdrola");
        iberdrola.setCountryId(country("ES"));
        iberdrola.setSectorId(sector("RENOVABLES", "Renovables"));
        position(iberdrola, "500");
        position(instrument(stockType, "Oro"), "200");

        var overview = overviewService.getOverview(TENANT, List.of(), false);

        assertThat(overview.getTotalCurrentValue()).isEqualByComparingTo("2000");
        assertThat(slices(overview.getRegions())).containsExactly("Norteamérica 700.00 35.00", "Europa 500.00 25.00", "Sin clasificar 800.00 40.00");
        assertThat(slices(overview.getSectors())).containsExactly("Tecnología 750.00 37.50", "Renovables 500.00 25.00", "Sin clasificar 750.00 37.50");
        assertThat(slices(overview.getMarketRegimes())).containsExactly("Mercados desarrollados 500.00 25.00", "Sin clasificar 1500.00 75.00");
        assertThat(slices(overviewService.getOverview(TENANT, List.of("ETF"), false).getRegions()))
                .containsExactly("Norteamérica 400.00 40.00", "Sin clasificar 600.00 60.00");
        assertThat(overviewService.getOverview(78L, List.of(), false).getRegions()).isEmpty();
    }

    @Test
    void aFundNeverCountsForMoreThanItsValue() {
        InvestmentInstrument etf = instrument(etfType, "ETF");
        typedByHand(etf, Dimension.REGION, region("EUROPE", "Europe"), "100");
        typedByHand(etf, Dimension.REGION, region("ASIA", "Asia"), "100");
        position(etf, "1000");

        assertThat(slices(overviewService.getOverview(TENANT, null, false).getRegions()))
                .containsExactlyInAnyOrder("Europa 500.00 50.00", "Asia 500.00 50.00");
    }

    @Test
    void eachSplitLeavesOutTheMoneyForWhichItMakesNoSense() {
        Long europe = region("EUROPE", "Europa");
        Long northAmerica = region("NORTH_AMERICA", "Norteamérica");
        Long technology = sector("TECHNOLOGY", "Tecnología");

        InvestmentInstrument gold = instrument(etfType, "Oro");
        classed(gold, AssetClass.COMMODITY, "100");
        gold.setRegionId(europe);
        position(gold, "1000");
        InvestmentInstrument bonds = instrument(etfType, "Bonos");
        classed(bonds, AssetClass.FIXED_INCOME, "100");
        bonds.setRegionId(europe);
        position(bonds, "2000");
        InvestmentInstrument mixed = instrument(etfType, "Mixto");
        classed(mixed, AssetClass.EQUITY, "50");
        classed(mixed, AssetClass.FIXED_INCOME, "30");
        classed(mixed, AssetClass.CASH, "20");
        typedByHand(mixed, Dimension.REGION, northAmerica, "50");
        typedByHand(mixed, Dimension.SECTOR, technology, "50");
        position(mixed, "1000");
        InvestmentInstrument apple = instrument(stockType, "Apple");
        apple.setRegionId(northAmerica);
        apple.setSectorId(technology);
        position(apple, "1000");
        position(instrument(typeId("CRYPTO"), "BTC"), "500");

        var overview = overviewService.getOverview(TENANT, List.of(), false);

        assertThat(slices(overview.getAssetClasses())).containsExactly("Renta fija 2300.00 41.82", "Renta variable 1500.00 27.27",
                "Materias primas 1000.00 18.18", "Criptomonedas 500.00 9.09", "Efectivo y monetarios 200.00 3.64");
        assertThat(overview.getRegionsBase()).isEqualByComparingTo("3800");
        assertThat(slices(overview.getRegions())).containsExactly("Europa 2000.00 52.63", "Norteamérica 1500.00 39.47", "Sin clasificar 300.00 7.89");
        assertThat(overview.getSectorsBase()).isEqualByComparingTo("1500");
        assertThat(slices(overview.getSectors())).containsExactly("Tecnología 1500.00 100.00");

        var all = overviewService.getOverview(TENANT, List.of(), true);
        assertThat(all.getRegionsBase()).isEqualByComparingTo("5500");
        assertThat(slices(all.getRegions())).containsExactly("Europa 3000.00 54.55", "Norteamérica 1500.00 27.27", "Sin clasificar 1000.00 18.18");
        assertThat(slices(all.getSectors())).containsExactly("Tecnología 1500.00 27.27", "Sin clasificar 4000.00 72.73");
        assertThat(slices(all.getAssetClasses())).isEqualTo(slices(overview.getAssetClasses()));

        var cryptoOnly = overviewService.getOverview(TENANT, List.of("CRYPTO"), false);
        assertThat(cryptoOnly.getRegions()).isEmpty();
        assertThat(cryptoOnly.getRegionsBase()).isEqualByComparingTo("0");
    }

    @Test
    void theAssetClassOfAFundCanBeTypedByHand() {
        InvestmentInstrument etf = instrument(etfType, "ETC");
        var request = InvestmentInstrumentExposureDTO.builder().dimension(Dimension.ASSET_CLASS)
                .assetClass(AssetClass.COMMODITY).weightPct(new BigDecimal("100")).build();

        var created = catalogService.createExposure(etf.getId(), request);
        assertThat(created.getBucketName()).isEqualTo("Materias primas");
        request.setAssetClass(AssetClass.CASH);
        assertThat(catalogService.updateExposure(etf.getId(), created.getId(), request).getAssetClass()).isEqualTo(AssetClass.CASH);
        request.setAssetClass(null);
        assertThatThrownBy(() -> catalogService.createExposure(etf.getId(), request)).isInstanceOf(InvestmentValidationException.class);
    }

    @Test
    void refreshingDropsWhatMakesNoSenseForTheAsset() {
        InvestmentInstrument gold = instrument(etfType, "Oro ETC");
        typedByHand(gold, Dimension.REGION, region("EUROPE", "Europa"), "100");
        typedByHand(gold, Dimension.SECTOR, sector("TECHNOLOGY", "Tecnología"), "100");
        when(finect.fetchExposures(gold)).thenReturn(List.of(classRow(AssetClass.COMMODITY, "100")));

        refreshService.refreshCompoundExposuresNow();

        assertThat(rowsOf(gold)).containsExactly("ASSET_CLASS COMMODITY 100");
    }

    @Test
    void theRowsOfAnInstrumentAreShownUnderTheNameOfTheirBucket() {
        InvestmentInstrument etf = instrument(etfType, "Euro Stoxx");
        typedByHand(etf, Dimension.SECTOR, sector("Technology", "Technology"), "18");
        typedByHand(etf, Dimension.REGION, region("Europe", "Europe"), "98");
        typedByHand(etf, Dimension.REGION, region("ESTADOS_UNIDOS", "Estados Unidos"), "1");

        assertThat(catalogService.getExposuresByInstrument(etf.getId()))
                .extracting(item -> item.getBucketCode() + " " + item.getBucketName())
                .containsExactlyInAnyOrder("TECHNOLOGY Tecnología", "EUROPE Europa", "ESTADOS_UNIDOS Estados Unidos");
    }

    private List<String> slices(List<ExposureOverviewBucketDTO> buckets) {
        return buckets.stream().map(item -> item.getName() + " " + item.getCurrentValue() + " " + item.getSharePct()).toList();
    }

    private List<String> rowsOf(InvestmentInstrument instrument) {
        Map<Long, String> countryNames = countries.findAll().stream()
                .collect(Collectors.toMap(InvestmentCountryCatalog::getId, InvestmentCountryCatalog::getName));
        return exposures.findAllWithBucketsByInstrumentId(instrument.getId()).stream()
                .map(item -> item.getDimension() + " " + switch (item.getDimension()) {
                    case REGION -> item.getRegion().getName();
                    case SECTOR -> item.getSector().getName();
                    case MARKET_REGIME -> item.getMarketRegime().getName();
                    case COUNTRY -> countryNames.get(item.getCountry().getId());
                    case INDUSTRY -> item.getIndustry().getName();
                    case ASSET_CLASS -> item.getAssetClass().name();
                } + " " + item.getWeightPct().stripTrailingZeros().toPlainString())
                .toList();
    }

    private void finectReturns(InvestmentInstrumentExposureDTO... rows) {
        when(finect.fetchExposures(any())).thenReturn(List.of(rows));
    }

    private InvestmentInstrumentExposureDTO row(Dimension dimension, String name, String weight) {
        return InvestmentInstrumentExposureDTO.builder().dimension(dimension).bucketName(name).weightPct(new BigDecimal(weight)).build();
    }

    private void typedByHand(InvestmentInstrument instrument, Dimension dimension, Long bucketId, String weight) {
        var row = InvestmentInstrumentExposure.builder().instrument(instrument).dimension(dimension).weightPct(new BigDecimal(weight));
        switch (dimension) {
            case REGION -> row.region(regions.getReferenceById(bucketId));
            case SECTOR -> row.sector(sectors.getReferenceById(bucketId));
            case COUNTRY -> row.country(countries.getReferenceById(bucketId));
            default -> throw new IllegalArgumentException(dimension.name());
        }
        exposures.saveAndFlush(row.build());
    }

    private InvestmentInstrumentExposureDTO classRow(AssetClass assetClass, String weight) {
        return InvestmentInstrumentExposureDTO.builder().dimension(Dimension.ASSET_CLASS).assetClass(assetClass)
                .weightPct(new BigDecimal(weight)).build();
    }

    private void classed(InvestmentInstrument instrument, AssetClass assetClass, String weight) {
        exposures.saveAndFlush(InvestmentInstrumentExposure.builder().instrument(instrument).dimension(Dimension.ASSET_CLASS)
                .assetClass(assetClass).weightPct(new BigDecimal(weight)).build());
    }

    private void position(InvestmentInstrument instrument, String value) {
        LocalDateTime now = LocalDateTime.now();
        investments.saveAndFlush(Investment.builder().tenantId(TENANT).typeId(instrument.getTypeId()).instrumentId(instrument.getId())
                .instrument(instrument).type(types.getReferenceById(instrument.getTypeId()))
                .name(instrument.getName()).currency("EUR").quantity(BigDecimal.ONE).investedAmount(BigDecimal.ONE)
                .currentValueCalculated(new BigDecimal(value)).createdAt(now).updatedAt(now).build());
    }

    private InvestmentInstrument instrument(Long typeId, String name) {
        return instruments.saveAndFlush(InvestmentInstrument.builder().typeId(typeId).code(name).symbol(name).name(name).currency("EUR").build());
    }

    private Long typeId(String code) {
        return types.findAll().stream().filter(type -> type.getCode().equals(code)).findFirst()
                .orElseGet(() -> types.saveAndFlush(InvestmentTypeCatalog.builder().code(code).name(code).build())).getId();
    }

    private Long country(String code) {
        return countries.saveAndFlush(InvestmentCountryCatalog.builder().code(code).name(code).build()).getId();
    }

    private Long region(String code, String name) {
        return regions.saveAndFlush(InvestmentRegionCatalog.builder().code(code).name(name).build()).getId();
    }

    private Long sector(String code, String name) {
        return sectors.saveAndFlush(InvestmentSectorCatalog.builder().code(code).name(name).build()).getId();
    }
}
