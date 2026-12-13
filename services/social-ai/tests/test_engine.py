import unittest
from datetime import datetime, timedelta, timezone

from app import engine


def now_iso(hours_ago: float = 0) -> str:
    return (datetime.now(timezone.utc) - timedelta(hours=hours_ago)).isoformat()


class RankingTests(unittest.TestCase):
    def test_followed_recent_engaging_item_wins(self):
        items = [
            {"id": "old", "creatorHandle": "stranger", "createdAt": now_iso(240), "likes": 1},
            {"id": "new", "creatorHandle": "friend", "createdAt": now_iso(1), "likes": 40, "comments": 8, "hasProduct": True},
            {"id": "seen", "creatorHandle": "friend", "createdAt": now_iso(1), "likes": 2000, "seen": True},
        ]
        ranked = engine.rank(items, {"following": ["friend"], "shoppingIntent": True}, limit=3)
        self.assertEqual([item["id"] for item in ranked][0], "new")
        self.assertEqual(ranked[-1]["id"], "seen")

    def test_report_penalty_demotes(self):
        items = [
            {"id": "reported", "creatorHandle": "friend", "createdAt": now_iso(1), "likes": 100, "reported": True},
            {"id": "clean", "creatorHandle": "friend", "createdAt": now_iso(6), "likes": 5},
        ]
        ranked = engine.rank(items, {"following": ["friend"]}, limit=2)
        self.assertEqual(ranked[0]["id"], "clean")

    def test_limit_is_bounded(self):
        items = [{"id": str(index), "createdAt": now_iso(index)} for index in range(150)]
        self.assertEqual(len(engine.rank(items, {}, limit=200)), 100)


class ModerationTests(unittest.TestCase):
    def test_spam_is_flagged_for_review_not_banned(self):
        result = engine.moderation_score({"text": "FREE MONEY click here https://x.test https://y.test https://z.test"})
        self.assertGreaterEqual(result["risk"], 0.5)
        self.assertEqual(result["recommendedAction"], "REVIEW")
        self.assertIn("SPAM", result["labels"])
        self.assertNotIn("ban", str(result).lower())

    def test_clean_caption_passes(self):
        result = engine.moderation_score({"text": "New cotton panjabi, hand-finished and ready for Eid."})
        self.assertEqual(result["recommendedAction"], "ALLOW")

    def test_bangla_spam_term_detected(self):
        result = engine.moderation_score({"text": "ফ্রি টাকা পেতে ইনবক্স করুন"})
        self.assertIn("SPAM", result["labels"])


class AnalyticsTests(unittest.TestCase):
    def test_rates_separate_clicks_from_orders(self):
        result = engine.creator_analytics([
            {"type": "VIEW", "value": 1000},
            {"type": "LIKE", "value": 50},
            {"type": "COMMENT", "value": 10},
            {"type": "PRODUCT_CLICK", "value": 100},
            {"type": "ORDER", "value": 4},
        ], followers_start=100, followers_end=140)
        self.assertEqual(result["engagementRate"], 6.0)
        self.assertEqual(result["productClickRate"], 10.0)
        self.assertEqual(result["conversionRate"], 4.0)
        self.assertEqual(result["orders"], 4)
        self.assertEqual(result["followerGrowth"], 40)


class AssistantTests(unittest.TestCase):
    def test_short_tone_leaves_one_clean_sentence(self):
        result = engine.caption_suggestions({"topic": "cotton panjabi", "language": "bn", "tone": "short"})
        self.assertTrue(result["captions"])
        for caption in result["captions"]:
            self.assertFalse(caption.endswith("।."), caption)
            self.assertTrue(caption.endswith("."), caption)
            self.assertNotIn("..", caption)

    def test_bangla_caption_and_tags(self):
        result = engine.caption_suggestions({"topic": "cotton panjabi", "language": "bn"})
        self.assertEqual(result["language"], "bn")
        self.assertTrue(any("\u0980" <= character <= "\u09FF" for caption in result["captions"] for character in caption))
        self.assertTrue(all(tag.startswith("#") for tag in result["hashtags"]))


class CommerceTests(unittest.TestCase):
    def test_relevance_matches_product_name(self):
        result = engine.product_relevance({
            "caption": "Testing the new cotton panjabi today",
            "products": [
                {"id": "p1", "name": "Cotton Panjabi", "category": "Fashion"},
                {"id": "p2", "name": "Wireless Earbuds", "category": "Electronics"},
            ],
        })
        self.assertEqual(result["matches"][0]["productId"], "p1")

    def test_media_plan_flags_long_video(self):
        result = engine.media_plan({"contentType": "video/mp4", "width": 1080, "height": 1920, "durationSeconds": 120})
        self.assertFalse(result["valid"])
        self.assertTrue(any("90 seconds" in problem for problem in result["problems"]))


if __name__ == "__main__":
    unittest.main()
