"""Schedule questions must not be mistaken for event titles."""

import unittest


class AssistantQuestionTitleTests(unittest.TestCase):
    """'apa jadwalku besok?' asks for the agenda; it is not an event title."""

    def test_schedule_questions_are_not_titles(self):
        from app.routers.assistant import _clean_title_query

        for question in ("apa jadwalku ?", "Apa jadwal saya besok", "what's on my calendar today", "show my schedule"):
            self.assertEqual(_clean_title_query(question), "", question)

    def test_real_titles_survive(self):
        from app.routers.assistant import _clean_title_query

        self.assertEqual(_clean_title_query("rapat budget"), "rapat budget")
        self.assertEqual(_clean_title_query("jadwal dokter"), "dokter")
        self.assertEqual(_clean_title_query("Team lunch"), "Team lunch")


if __name__ == "__main__":
    unittest.main()
