import { Controller, Get, Param, Query } from "@nestjs/common";
import { CatalogQueryDto, SearchSuggestionsQueryDto } from "./dto/catalog-query.dto";
import { CatalogService } from "./catalog.service";

@Controller("catalog")
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get("categories")
  getCategories() {
    return this.catalog.getCategories();
  }

  @Get("category-attributes")
  getCategoryAttributes(@Query("categoryId") categoryId?: string) {
    return this.catalog.getCategoryAttributes(categoryId);
  }

  @Get("category-redirects/:slug")
  getCategoryRedirect(@Param("slug") slug: string) {
    return this.catalog.getCategoryRedirect(slug);
  }

  @Get("search/suggestions")
  getSuggestions(@Query() query: SearchSuggestionsQueryDto) {
    return this.catalog.searchSuggestions(query);
  }

  @Get("products/:slug")
  getProduct(@Param("slug") slug: string) {
    return this.catalog.getProductBySlug(slug);
  }

  @Get("stores")
  getStores(@Query() query: CatalogQueryDto) {
    return this.catalog.getStores(query);
  }

  @Get("stores/:storeSlug")
  getStorefront(@Param("storeSlug") storeSlug: string, @Query() query: CatalogQueryDto) {
    return this.catalog.getStorefront(storeSlug, query);
  }

  @Get("products")
  getProducts(@Query() query: CatalogQueryDto) {
    return this.catalog.getProducts(query);
  }

  @Get("recommended")
  getRecommended(@Query("limit") limit?: string) {
    return this.catalog.getRecommendedProducts(Number(limit) || 12);
  }
}
