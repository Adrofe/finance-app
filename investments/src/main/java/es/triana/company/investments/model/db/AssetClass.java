package es.triana.company.investments.model.db;

/** What the money is actually invested in, whatever wraps it: a stock, a fund or an ETF. */
public enum AssetClass {
    EQUITY("Renta variable"),
    FIXED_INCOME("Renta fija"),
    COMMODITY("Materias primas"),
    CASH("Efectivo y monetarios"),
    CRYPTO("Criptomonedas"),
    OTHER("Otros");

    private final String label;

    AssetClass(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }
}
