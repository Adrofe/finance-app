package es.triana.company.investments.controller;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import es.triana.company.investments.model.api.ApiResponse;
import es.triana.company.investments.model.api.DividendDTO;
import es.triana.company.investments.model.api.DividendLinkRequest;
import es.triana.company.investments.model.api.DividendRequest;
import es.triana.company.investments.security.TenantContext;
import es.triana.company.investments.service.DividendService;
import jakarta.validation.Valid;

@RestController
@RequestMapping("/v1/api/investments/dividends")
public class DividendController {

    private final DividendService dividendService;
    private final TenantContext tenantContext;

    public DividendController(DividendService dividendService, TenantContext tenantContext) {
        this.dividendService = dividendService;
        this.tenantContext = tenantContext;
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<DividendDTO>>> getAll() {
        List<DividendDTO> data = dividendService.getByTenant(tenantContext.getCurrentTenantId());
        return ResponseEntity.ok(new ApiResponse<>(200, "Dividends retrieved successfully", data));
    }

    /** Records a dividend and creates its income transaction in banking. */
    @PostMapping
    public ResponseEntity<ApiResponse<DividendDTO>> create(@Valid @RequestBody DividendRequest request) {
        DividendDTO data = dividendService.create(request, tenantContext.getCurrentTenantId(), tenantContext.getCurrentToken());
        return ResponseEntity.status(HttpStatus.CREATED).body(new ApiResponse<>(201, "Dividend created successfully", data));
    }

    /** Records as a dividend an income that already exists in banking. */
    @PostMapping("/link")
    public ResponseEntity<ApiResponse<DividendDTO>> link(@Valid @RequestBody DividendLinkRequest request) {
        DividendDTO data = dividendService.link(request, tenantContext.getCurrentTenantId(), tenantContext.getCurrentToken());
        return ResponseEntity.status(HttpStatus.CREATED).body(new ApiResponse<>(201, "Dividend linked successfully", data));
    }

    @PutMapping("/{id}")
    public ResponseEntity<ApiResponse<DividendDTO>> update(@PathVariable("id") Long id, @Valid @RequestBody DividendRequest request) {
        DividendDTO data = dividendService.update(id, request, tenantContext.getCurrentTenantId(), tenantContext.getCurrentToken());
        return ResponseEntity.ok(new ApiResponse<>(200, "Dividend updated successfully", data));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> delete(
            @PathVariable("id") Long id,
            @RequestParam(name = "keepTransaction", defaultValue = "false") boolean keepTransaction) {
        dividendService.delete(id, keepTransaction, tenantContext.getCurrentTenantId(), tenantContext.getCurrentToken());
        return ResponseEntity.ok(new ApiResponse<>(200, "Dividend deleted successfully", null));
    }
}
