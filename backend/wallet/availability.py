from staff.flags import flag_enabled

from . import apple, passes


def wallet_flags(card):
    """{apple, google}: which "Add to Wallet" buttons work for this card (the public card JSON shows them)."""
    return {
        "apple": apple.is_configured(),
        "google": passes.is_configured() and flag_enabled("wallet_google", card.workspace),
    }
