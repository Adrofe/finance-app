package es.triana.company.investments.model.api;

import java.math.BigDecimal;
import java.util.List;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ExposureOverviewDTO {

    private BigDecimal totalCurrentValue;
    private List<String> appliedTypeCodes;
    private List<ExposureOverviewBucketDTO> assetClasses;
    private List<ExposureOverviewBucketDTO> regions;
    private List<ExposureOverviewBucketDTO> sectors;
    private List<ExposureOverviewBucketDTO> marketRegimes;
    /** Money that each split is made of. The asset classes are always over the total. */
    private BigDecimal regionsBase;
    private BigDecimal sectorsBase;
    private BigDecimal marketRegimesBase;
}