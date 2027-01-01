package es.triana.company.investments.service;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The only buckets in which the exposure of the portfolio is split, each with every name it goes by.
 *
 * <p>The same bucket arrives in several ways: Finect names its areas in Spanish and its sectors in
 * English, and the catalogs are written by hand. Everything is brought to these buckets, so that two
 * names never make two slices.
 */
final class ExposureTaxonomy {

    /**
     * @param names every way to call the whole bucket
     * @param areas what is only a part of it, such as the United States in North America
     */
    record Bucket(String code, String name, Set<String> names, Set<String> areas) {
        boolean isCalled(String value) {
            return names.contains(normalize(value));
        }

        boolean covers(String value) {
            return isCalled(value) || areas.contains(normalize(value));
        }

        Bucket withAreas(String... values) {
            return new Bucket(code, name, names, normalizeAll(values));
        }
    }

    static final Bucket NORTH_AMERICA = bucket("NORTH_AMERICA", "Norteamérica", "América del Norte", "Norte América")
            .withAreas("Estados Unidos", "EEUU", "EE. UU.", "US", "USA", "United States", "Canadá", "Canada");
    static final Bucket EUROPE = bucket("EUROPE", "Europa")
            .withAreas("EU", "European Union", "Unión Europea", "Zona Euro", "Eurozona", "Eurozone",
                    "Europa (ex-Zona Euro)", "Europe ex-Euro", "Europa Occidental", "Western Europe",
                    "Europa Desarrollada", "Developed Europe", "Europe Developed", "Europa Emergente",
                    "Emerging Europe", "Europe Emerging", "Reino Unido", "United Kingdom", "UK");
    static final Bucket ASIA = bucket("ASIA", "Asia", "Asia Pacífico", "Asia Pacific", "APAC")
            .withAreas("Japón", "Japan", "Asia Desarrollada", "Developed Asia", "Asia Developed", "Asia Emergente",
                    "Emerging Asia", "Asia Emerging", "Asia ex-Japón", "Asia ex-Japan");
    static final Bucket OCEANIA = bucket("OCEANIA", "Oceanía",
            "Australasia", "Australia y Nueva Zelanda", "Australia & New Zealand")
            .withAreas("Australia");
    static final Bucket LATIN_AMERICA = bucket("LATIN_AMERICA", "Latinoamérica",
            "Iberoamérica", "América Latina", "LATAM")
            .withAreas("Sudamérica", "América del Sur", "South America");
    static final Bucket AFRICA_MIDDLE_EAST = bucket("AFRICA_MIDDLE_EAST", "África y Oriente Medio",
            "África/Oriente Medio", "Oriente Medio y África", "Africa & Middle East", "Middle East & Africa",
            "Africa and Middle East", "Middle East and Africa")
            .withAreas("África", "Oriente Medio", "Middle East");

    static final List<Bucket> REGIONS =
            List.of(NORTH_AMERICA, EUROPE, ASIA, OCEANIA, LATIN_AMERICA, AFRICA_MIDDLE_EAST);

    static final List<Bucket> SECTORS = List.of(
            bucket("TECHNOLOGY", "Tecnología", "Information Technology", "Tecnología de la información", "IT", "Tech"),
            bucket("FINANCIAL_SERVICES", "Servicios financieros", "Financials", "Financial", "Finance", "Finanzas",
                    "Financiero", "Financieras"),
            bucket("HEALTHCARE", "Salud", "Health Care", "Health", "Sanidad", "Cuidado de la salud"),
            bucket("CONSUMER_CYCLICAL", "Consumo cíclico", "Consumer Discretionary", "Consumo discrecional"),
            bucket("CONSUMER_DEFENSIVE", "Consumo defensivo", "Consumer Staples", "Consumo básico", "Consumo no cíclico"),
            bucket("INDUSTRIALS", "Industria", "Industrial", "Industriales"),
            bucket("COMMUNICATION_SERVICES", "Comunicaciones", "Communication", "Communications", "Telecommunications",
                    "Telecommunication Services", "Telecom", "Telecomunicaciones", "Comunicación",
                    "Servicios de comunicación", "Servicios de comunicaciones"),
            bucket("ENERGY", "Energía"),
            bucket("BASIC_MATERIALS", "Materiales básicos", "Materials", "Materiales", "Materias primas"),
            bucket("UTILITIES", "Servicios públicos", "Utility", "Suministros", "Servicios básicos"),
            bucket("REAL_ESTATE", "Inmobiliario", "Inmobiliaria", "Bienes raíces", "Bienes inmuebles"));

    static final Bucket DEVELOPED = bucket("DEVELOPED", "Mercados desarrollados",
            "Mercado Desarrollado", "País Desarrollado", "Países Desarrollados", "Desarrollado", "Desarrollados",
            "Developed Market", "Developed Markets", "Developed Countries");
    static final Bucket EMERGING = bucket("EMERGING", "Mercados emergentes",
            "Mercado Emergente", "País Emergente", "Países Emergentes", "Emergente", "Emergentes",
            "Emerging Market", "Emerging Markets", "Emerging Countries");

    static final List<Bucket> MARKET_REGIMES = List.of(DEVELOPED, EMERGING);

    /** Region by ISO code. South Korea and Taiwan count as developed, as they do in the data of Finect. */
    private static final Map<Bucket, String> DEVELOPED_COUNTRIES = Map.of(
            NORTH_AMERICA, "US CA",
            EUROPE, "ES FR DE IT PT NL BE LU IE AT FI GR CY MT EE LV LT SI SK HR GB UK CH SE NO DK IS LI MC JE GG IM GI",
            ASIA, "JP HK SG KR TW MO",
            OCEANIA, "AU NZ",
            AFRICA_MIDDLE_EAST, "IL");
    private static final Map<Bucket, String> EMERGING_COUNTRIES = Map.of(
            EUROPE, "PL CZ HU RO BG RS RU UA TR BA MK AL MD BY ME GE KZ",
            ASIA, "CN IN ID MY TH PH VN PK BD LK MN KH",
            LATIN_AMERICA, "BR MX AR CL CO PE UY PY BO EC VE PA CR DO GT",
            AFRICA_MIDDLE_EAST, "AE SA QA KW BH OM JO LB EG MA TN ZA NG KE GH");

    private ExposureTaxonomy() {
    }

    /** The bucket where any of the given names belongs, usually the code and the name of a catalog row. */
    static Optional<Bucket> find(List<Bucket> buckets, String... values) {
        return buckets.stream().filter(bucket -> Arrays.stream(values).anyMatch(bucket::covers)).findFirst();
    }

    static Optional<Bucket> regionOfCountry(String countryCode) {
        return bucketOfCountry(DEVELOPED_COUNTRIES, countryCode)
                .or(() -> bucketOfCountry(EMERGING_COUNTRIES, countryCode));
    }

    static Optional<Bucket> marketRegimeOfCountry(String countryCode) {
        if (bucketOfCountry(DEVELOPED_COUNTRIES, countryCode).isPresent()) {
            return Optional.of(DEVELOPED);
        }
        return bucketOfCountry(EMERGING_COUNTRIES, countryCode).map(region -> EMERGING);
    }

    static String normalize(String value) {
        return value == null ? "" : Normalizer.normalize(value, Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", " ")
                .trim();
    }

    private static Optional<Bucket> bucketOfCountry(Map<Bucket, String> countries, String countryCode) {
        if (countryCode == null || countryCode.isBlank()) {
            return Optional.empty();
        }
        String code = countryCode.trim().toUpperCase(Locale.ROOT);
        return countries.entrySet().stream()
                .filter(entry -> Arrays.asList(entry.getValue().split(" ")).contains(code))
                .map(Map.Entry::getKey)
                .findFirst();
    }

    private static Bucket bucket(String code, String name, String... otherNames) {
        Set<String> names = new HashSet<>(normalizeAll(otherNames));
        names.add(normalize(code));
        names.add(normalize(name));
        return new Bucket(code, name, Set.copyOf(names), Set.of());
    }

    private static Set<String> normalizeAll(String... values) {
        return Arrays.stream(values).map(ExposureTaxonomy::normalize).collect(Collectors.toUnmodifiableSet());
    }
}
