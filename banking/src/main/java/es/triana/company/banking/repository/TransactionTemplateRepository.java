package es.triana.company.banking.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import es.triana.company.banking.model.db.TransactionTemplate;

public interface TransactionTemplateRepository extends JpaRepository<TransactionTemplate, Long> {
    List<TransactionTemplate> findAllByTenantIdOrderByNameAsc(Long tenantId);
    Optional<TransactionTemplate> findByIdAndTenantId(Long id, Long tenantId);
}