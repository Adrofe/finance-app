package es.triana.company.banking.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.PostgreSQLContainer;

import es.triana.company.banking.model.api.MerchantDTO;
import es.triana.company.banking.repository.CategoryRepository;
import jakarta.persistence.EntityManager;

@SpringBootTest(properties = { "server.port=0", "spring.jpa.hibernate.ddl-auto=validate", "spring.jpa.properties.hibernate.default_schema=banking", "spring.flyway.schemas=banking" })
@Transactional
class MerchantPersistenceIntegrationTest {
    private static final PostgreSQLContainer<?> DATABASE = new PostgreSQLContainer<>("postgres:18");

    @BeforeAll
    static void startDatabase() {
        assumeTrue(DockerClientFactory.instance().isDockerAvailable(), "Docker is required for PostgreSQL integration tests");
        DATABASE.start();
    }

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", DATABASE::getJdbcUrl);
        registry.add("spring.datasource.username", DATABASE::getUsername);
        registry.add("spring.datasource.password", DATABASE::getPassword);
    }

    @AfterAll
    static void stopDatabase() { if (DATABASE.isRunning()) DATABASE.stop(); }

    @Autowired private MerchantService service;
    @Autowired private CategoryRepository categories;
    @Autowired private EntityManager entityManager;
    @MockitoBean private JwtDecoder jwtDecoder;

    @Test
    void persistsDefaultsAfterMigrationAndSupportsUpdatingAndClearingThem() {
        Long categoryId = categories.findAll().getFirst().getId();
        MerchantDTO created = service.createMerchant(MerchantDTO.builder().name("Merchant defaults test")
                .categoryId(categoryId).defaultDescription("Weekly shop").build());
        entityManager.flush();
        entityManager.clear();

        MerchantDTO stored = service.getMerchantById(created.getId());
        assertEquals(categoryId, stored.getCategoryId());
        assertEquals("Weekly shop", stored.getDefaultDescription());
        service.updateMerchant(created.getId(), MerchantDTO.builder().name("Merchant defaults test").categoryId(categoryId).defaultDescription("Updated").build());
        entityManager.flush();
        entityManager.clear();
        assertEquals("Updated", service.getMerchantById(created.getId()).getDefaultDescription());
        service.updateMerchant(created.getId(), MerchantDTO.builder().categoryId(categoryId).defaultDescription("").build());
        entityManager.flush();
        entityManager.clear();
        assertNull(service.getMerchantById(created.getId()).getDefaultDescription());
    }
}