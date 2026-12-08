import unittest

from check_chat_history import assert_unique_messages


class ChatHistoryVerificationTest(unittest.TestCase):
    def test_accepts_exactly_one_of_each_message_across_pages(self):
        pages = {
            None: {"messages": [{"text": "TG361 offline"}], "next_cursor": "older"},
            "older": {"messages": [{"text": "TG361 online"}], "next_cursor": None},
        }
        assert_unique_messages(pages.__getitem__)

    def test_rejects_duplicate_outside_first_page(self):
        pages = {
            None: {"messages": [{"text": "TG361 offline"}], "next_cursor": "older"},
            "older": {
                "messages": [{"text": "TG361 offline"}, {"text": "TG361 online"}],
                "next_cursor": None,
            },
        }
        with self.assertRaises(AssertionError):
            assert_unique_messages(pages.__getitem__)

    def test_rejects_missing_messages_and_repeated_cursor(self):
        with self.assertRaises(AssertionError):
            assert_unique_messages(lambda _: {"messages": [], "next_cursor": None})
        with self.assertRaises(AssertionError):
            assert_unique_messages(lambda _: {"messages": [], "next_cursor": "same"})


if __name__ == "__main__":
    unittest.main()
