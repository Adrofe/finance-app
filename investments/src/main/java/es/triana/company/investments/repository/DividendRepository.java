package es.triana.company.investments.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import es.triana.company.investments.model.db.Dividend;

public interface DividendRepository extends JpaRepository<Dividend, Long> {

    List<Dividend> findByTenantIdOrderByPaymentDateDescIdDesc(Long tenantId);

    Optional<Dividend> findByIdAndTenantId(Long id, Long tenantId);

    boolean existsByTenantIdAndTransactionId(Long tenantId, Long transactionId);
}
