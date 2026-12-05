from app.domain.shared.moderation import Verdict


class ApproveAllModerator:
    """Temporary moderator; TG-81 will remove it from the wiring."""

    async def moderate(self, text: str) -> Verdict:
        return Verdict.ALLOW
