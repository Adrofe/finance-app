package es.triana.company.banking.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;

import es.triana.company.banking.model.api.MerchantDTO;
import es.triana.company.banking.model.db.Category;
import es.triana.company.banking.model.db.Merchant;
import es.triana.company.banking.repository.CategoryRepository;
import es.triana.company.banking.repository.MerchantRepository;
import es.triana.company.banking.repository.TransactionRepository;
import es.triana.company.banking.service.mapper.MerchantMapper;

@ExtendWith(MockitoExtension.class)
class MerchantServiceTest {
    @Mock private MerchantRepository merchants;
    @Mock private CategoryRepository categories;
    @Mock private TransactionRepository transactions;
    @Spy private MerchantMapper mapper = new MerchantMapper();
    @InjectMocks private MerchantService service;

    @Test
    void createsMerchantWithCategoryAndDefaultDescription() {
        when(categories.findById(2L)).thenReturn(Optional.of(Category.builder().id(2L).name("Food").build()));
        when(merchants.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        MerchantDTO result = service.createMerchant(MerchantDTO.builder().name("Market").categoryId(2L).defaultDescription("  Weekly shop  ").build());
        assertEquals(2L, result.getCategoryId());
        assertEquals("Weekly shop", result.getDefaultDescription());
    }

    @Test
    void updatesOrClearsTheDefaultDescriptionAndPreservesItForOlderClients() {
        Merchant merchant = Merchant.builder().id(1L).name("Market").defaultDescription("Previous").build();
        when(merchants.findById(1L)).thenReturn(Optional.of(merchant));
        when(merchants.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        assertEquals("Previous", service.updateMerchant(1L, MerchantDTO.builder().build()).getDefaultDescription());
        assertEquals("New note", service.updateMerchant(1L, MerchantDTO.builder().defaultDescription(" New note ").build()).getDefaultDescription());
        assertNull(service.updateMerchant(1L, MerchantDTO.builder().defaultDescription(" ").build()).getDefaultDescription());
    }
}