package es.triana.company.banking.controller;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import es.triana.company.banking.model.api.ApiResponse;
import es.triana.company.banking.model.api.TransactionTemplateDTO;
import es.triana.company.banking.security.TenantContext;
import es.triana.company.banking.service.TransactionTemplateService;

@RestController
@RequestMapping("/v1/api/transaction-templates")
public class TransactionTemplateController {
    private final TransactionTemplateService service;
    private final TenantContext tenantContext;

    public TransactionTemplateController(TransactionTemplateService service, TenantContext tenantContext) {
        this.service = service;
        this.tenantContext = tenantContext;
    }

    @GetMapping
    public ResponseEntity<ApiResponse<List<TransactionTemplateDTO>>> list() {
        return ResponseEntity.ok(new ApiResponse<>(200, "Templates retrieved", service.list(tenantContext.getCurrentTenantId())));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<TransactionTemplateDTO>> create(@RequestBody TransactionTemplateDTO request) {
        return ResponseEntity.status(201).body(new ApiResponse<>(201, "Template created", service.save(tenantContext.getCurrentTenantId(), null, request)));
    }

    @PutMapping("/{id}")
    public ResponseEntity<ApiResponse<TransactionTemplateDTO>> update(@PathVariable("id") Long id, @RequestBody TransactionTemplateDTO request) {
        return ResponseEntity.ok(new ApiResponse<>(200, "Template updated", service.save(tenantContext.getCurrentTenantId(), id, request)));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<ApiResponse<Void>> delete(@PathVariable("id") Long id) {
        service.delete(tenantContext.getCurrentTenantId(), id);
        return ResponseEntity.ok(new ApiResponse<>(200, "Template deleted", null));
    }
}