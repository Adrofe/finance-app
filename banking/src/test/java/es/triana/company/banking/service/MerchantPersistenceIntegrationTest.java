package es.triana.company.banking.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assumptions.assumeTrue;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.containers.PostgreSQLContainer;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.Set;

import es.triana.company.banking.model.api.MerchantDTO;
import es.triana.company.banking.model.api.TransactionTemplateDTO;
import es.triana.company.banking.model.api.TransactionTemplateMode;
import es.triana.company.banking.model.db.Account;
import es.triana.company.banking.model.db.Tag;
import es.triana.company.banking.repository.AccountsRepository;
import es.triana.company.banking.repository.CategoryRepository;
import es.triana.company.banking.repository.TagRepository;
import es.triana.company.banking.service.exception.TransactionNotFoundException;
import jakarta.persistence.EntityManager;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = { "server.port=0", "spring.jpa.hibernate.ddl-auto=validate", "spring.jpa.properties.hibernate.default_schema=banking", "spring.flyway.enabled=true", "spring.flyway.locations=classpath:db/migration", "spring.flyway.schemas=banking", "spring.flyway.default-schema=banking" })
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
    @Autowired private TransactionTemplateService templates;
    @Autowired private AccountsRepository accounts;
    @Autowired private TagRepository tags;
    @Autowired private EntityManager entityManager;
    @MockitoBean private JwtDecoder jwtDecoder;
    @LocalServerPort private int port;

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

    @Test
    void persistsTenantTemplatesAndTagsAndAllowsUpdatingAndDeleting() {
        Account account = accounts.save(Account.builder().tenantId(10L).name("Template account").currency("EUR").isActive(true).build());
        Tag tag = tags.save(Tag.builder().tenantId(10L).name("Recurring test").build());
        TransactionTemplateDTO request = new TransactionTemplateDTO();
        request.setName("Rent");
        request.setMode(TransactionTemplateMode.EXPENSE);
        request.setAmount(new BigDecimal("-800.00"));
        request.setSourceAccountId(account.getId());
        request.setCategoryId(categories.findAll().getFirst().getId());
        request.setTagIds(Set.of(tag.getId()));
        TransactionTemplateDTO created = templates.save(10L, null, request);
        entityManager.flush();
        entityManager.clear();
        assertEquals(1, templates.list(10L).size());
        assertEquals(Set.of(tag.getId()), templates.list(10L).getFirst().getTagIds());
        assertEquals(0, templates.list(11L).size());
        assertThrows(TransactionNotFoundException.class, () -> templates.delete(11L, created.getId()));
        request.setName("Rent updated");
        request.setAmount(new BigDecimal("-900.00"));
        request.setTagIds(Set.of());
        templates.save(10L, created.getId(), request);
        entityManager.flush();
        entityManager.clear();
        assertEquals("Rent updated", templates.list(10L).getFirst().getName());
        assertEquals(Set.of(), templates.list(10L).getFirst().getTagIds());
        templates.delete(10L, created.getId());
        entityManager.flush();
        assertEquals(0, templates.list(10L).size());
    }

        @Test
        @Transactional(propagation = Propagation.NOT_SUPPORTED)
        void authenticatedTemplateApiEnforcesTenantIsolation() throws Exception {
        Instant now = Instant.now();
        when(jwtDecoder.decode("template-owner")).thenReturn(Jwt.withTokenValue("template-owner").header("alg", "none").subject("owner")
            .claim("tenant_id", 70L).issuedAt(now).expiresAt(now.plusSeconds(3600)).build());
        when(jwtDecoder.decode("template-other")).thenReturn(Jwt.withTokenValue("template-other").header("alg", "none").subject("other")
            .claim("tenant_id", 71L).issuedAt(now).expiresAt(now.plusSeconds(3600)).build());
        HttpClient client = HttpClient.newHttpClient();
        String base = "http://127.0.0.1:" + port + "/v1/api/transaction-templates";
        HttpRequest create = HttpRequest.newBuilder(URI.create(base)).header("Authorization", "Bearer template-owner")
            .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{\"name\":\"Rent\",\"mode\":\"EXPENSE\",\"amount\":-800,\"tenantId\":71}")).build();
        HttpResponse<String> created = client.send(create, HttpResponse.BodyHandlers.ofString());
        assertEquals(201, created.statusCode(), created.body());
        long id = new JsonMapper().readTree(created.body()).get("data").get("id").asLong();
        HttpRequest otherList = HttpRequest.newBuilder(URI.create(base)).header("Authorization", "Bearer template-other").GET().build();
        assertEquals(0, new JsonMapper().readTree(client.send(otherList, HttpResponse.BodyHandlers.ofString()).body()).get("data").size());
        HttpRequest otherDelete = HttpRequest.newBuilder(URI.create(base + "/" + id)).header("Authorization", "Bearer template-other").DELETE().build();
        assertEquals(404, client.send(otherDelete, HttpResponse.BodyHandlers.ofString()).statusCode());
        HttpRequest anonymous = HttpRequest.newBuilder(URI.create(base)).GET().build();
        assertEquals(401, client.send(anonymous, HttpResponse.BodyHandlers.ofString()).statusCode());
        HttpRequest invalid = HttpRequest.newBuilder(URI.create(base)).header("Authorization", "Bearer template-owner")
            .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{\"name\":\" \",\"mode\":\"EXPENSE\"}")).build();
        assertEquals(400, client.send(invalid, HttpResponse.BodyHandlers.ofString()).statusCode());
        }
}