import unittest

from app import engine


class RecognitionTests(unittest.TestCase):
    def test_caption_and_hashtag_categories_detected(self):
        result = engine.recognize_content({
            "contentId": "post-1",
            "contentType": "IMAGE",
            "caption": "Just bought a new smartphone and a charger.",
            "hashtags": ["#smartphone", "#accessories"],
            "media": {"contentType": "image/jpeg"},
        })
        self.assertEqual(result["contentType"], "IMAGE")
        self.assertIn("smartphones", result["categories"])
        self.assertIn("accessories", result["categories"])

    def test_no_vision_model_warns(self):
        result = engine.recognize_content({
            "contentId": "post-1",
            "contentType": "IMAGE",
            "caption": "A phone on the desk.",
            "media": {"contentType": "image/jpeg"},
        })
        self.assertIn("vision", result["notes"][0].lower())

    def test_possible_brand_extracted(self):
        result = engine.recognize_content({
            "contentId": "post-1",
            "contentType": "IMAGE",
            "caption": "Testing an iPhone.",
            "media": {"contentType": "image/jpeg"},
        })
        self.assertEqual(result["possibleBrand"], "iphone")

    def test_similar_breeds_no_brand(self):
        result = engine.recognize_content({
            "contentId": "post-1",
            "contentType": "IMAGE",
            "caption": "An old phone and a Samsung.",
            "media": {"contentType": "image/jpeg"},
        })
        self.assertIsNone(result["possibleBrand"])


class MatchTests(unittest.TestCase):
    def test_exact_match_only_for_attached_product(self):
        result = engine.match_products({
            "contentId": "post-1",
            "recognized": {
                "attachedProductId": "p1",
                "categories": ["smartphones"],
                "observedKeywords": ["smartphone"],
                "hashtags": [],
            },
            "products": [
                {"id": "p1", "name": "Smartphone X", "category": "smartphones"},
                {"id": "p2", "name": "Wireless Charger", "category": "accessories"},
            ],
        })
        self.assertEqual(result["exactMatches"][0]["productId"], "p1")
        self.assertEqual(result["exactMatches"][0]["matchType"], "exact")

    def test_related_matches_ranked(self):
        result = engine.match_products({
            "contentId": "post-1",
            "recognized": {
                "categories": ["smartphones"],
                "observedKeywords": ["smartphone"],
                "hashtags": [],
            },
            "products": [
                {"id": "p1", "name": "Smartphone X", "category": "smartphones"},
                {"id": "p2", "name": "Wireless Charger", "category": "accessories"},
                {"id": "p3", "name": "Fiction Book", "category": "books"},
            ],
        })
        self.assertTrue(all(m["matchType"] == "related" for m in result["relatedMatches"]))
        self.assertIn("p1", [m["productId"] for m in result["relatedMatches"]])


class EligibilityTests(unittest.TestCase):
    def test_active_in_stock_product_is_eligible(self):
        result = engine.eligibility({
            "productDetails": {
                "status": "ACTIVE",
                "stockAvailable": True,
                "sellerActive": True,
                "approvedForPromotion": True,
                "pricePaisa": "5000",
                "discountPaisa": "1000",
            },
        })
        self.assertTrue(result["eligible"])
        self.assertEqual(result["effectivePrice"], 4000)

    def test_out_of_stock_is_dropped(self):
        result = engine.eligibility({
            "productDetails": {
                "status": "ACTIVE",
                "stockAvailable": False,
            },
        })
        self.assertFalse(result["eligible"])
        self.assertEqual(result["action"], "drop")

    def test_suspended_seller_is_dropped(self):
        result = engine.eligibility({
            "productDetails": {
                "status": "ACTIVE",
                "stockAvailable": True,
                "sellerActive": False,
            },
        })
        self.assertFalse(result["eligible"])


class RankingTests(unittest.TestCase):
    def test_exact_only_mode_filters_related(self):
        result = engine.ranking({
            "contentId": "post-1",
            "recognized": {"attachedProductId": "p1", "categories": ["smartphones"], "observedKeywords": ["smartphone"]},
            "products": [{"id": "p1", "name": "Smartphone X", "category": "smartphones"}],
            "productDetails": {"p1": {"status": "ACTIVE", "stockAvailable": True, "sellerActive": True, "pricePaisa": "5000"}},
            "creatorSettings": {"exactMatchOnly": True, "maxExactMatches": 1},
        })
        self.assertEqual(len(result["exact"]), 1)
        self.assertEqual(len(result["related"]), 0)

    def test_recommended_ignores_out_of_stock(self):
        result = engine.ranking({
            "contentId": "post-1",
            "recognized": {"categories": ["smartphones"], "observedKeywords": ["smartphone"]},
            "products": [{"id": "p1", "name": "Smartphone X", "category": "smartphones"}],
            "productDetails": {"p1": {"status": "ACTIVE", "stockAvailable": False, "sellerActive": True, "pricePaisa": "5000"}},
        })
        self.assertEqual(len(result["exact"]), 0)
        self.assertEqual(len(result["related"]), 0)


class AnalyticsTests(unittest.TestCase):
    def test_conversion_separates_clicks_from_orders(self):
        result = engine.conversion_report({"impressions": 1000, "clicks": 50, "orders": 2})
        self.assertEqual(result["clickThroughRate"], 5.0)
        self.assertEqual(result["conversionRate"], 4.0)
        self.assertEqual(result["orders"], 2)
