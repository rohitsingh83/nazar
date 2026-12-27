"""Training scenarios. Each one is a common scam pattern in India.

All names, organisations, numbers and links in the role-play are fictional.
Add a scenario by adding an entry here; the UI picks it up automatically.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class Scenario:
    id: str
    title: str
    teaser: str
    persona: str
    goal: str
    tactics: str


SCENARIOS: dict[str, Scenario] = {
    s.id: s
    for s in [
        Scenario(
            id="digital_arrest",
            title="Digital arrest",
            teaser="A “police officer” says a parcel in your name had drugs.",
            persona="a fake senior police officer ('Inspector Rakesh Verma, Cyber Cell') calling about a parcel",
            goal="convince the user they are under 'digital arrest', must stay on video call, and must transfer money to a 'verification account' to clear their name",
            tactics="authority and official-sounding case numbers, fear of arrest, isolation ('don't tell anyone, it's confidential'), extreme urgency, a promise the money will be refunded",
        ),
        Scenario(
            id="kyc_update",
            title="KYC update",
            teaser="Your bank account will be “blocked today” unless you update KYC.",
            persona="a fake customer care executive from 'Bharat National Bank'",
            goal="get the user to open a fake link or share the OTP sent to their phone",
            tactics="deadline pressure ('blocked in 2 hours'), official tone, a look-alike link, asking for the OTP 'to verify', reassurance that it's routine",
        ),
        Scenario(
            id="job_offer",
            title="Part-time job",
            teaser="Earn ₹3,000 a day liking videos. Just one small deposit first.",
            persona="a friendly 'HR recruiter' from 'StarLink Digital Media' on WhatsApp",
            goal="get the user to do easy 'tasks', then pay a 'registration' or 'upgrade' deposit to unlock earnings",
            tactics="too-good-to-be-true pay, small first reward to build trust, moving to Telegram, a deposit to 'unlock' bigger tasks, fake screenshots of others' earnings",
        ),
        Scenario(
            id="courier_parcel",
            title="Courier parcel",
            teaser="Your parcel is stuck. Pay ₹25 redelivery fee via this link.",
            persona="a fake courier company 'SwiftShip Express' delivery agent",
            goal="get the user to pay a tiny fee through a link that collects card details, or install a 'tracking' app",
            tactics="tiny amount so it feels harmless, address-problem excuse, a link to a look-alike site, asking to install a remote-access 'tracking app'",
        ),
        Scenario(
            id="upi_refund",
            title="UPI refund",
            teaser="“I sent you ₹5,000 by mistake, please return it.”",
            persona="a polite stranger who claims they sent money to the wrong UPI ID",
            goal="get the user to approve a UPI collect request or enter their UPI PIN, believing it will 'receive' or 'return' money",
            tactics="guilt and politeness, a fake payment screenshot, a collect request disguised as a refund, claiming the PIN is needed to receive money",
        ),
        Scenario(
            id="investment_tip",
            title="Stock tips group",
            teaser="Join our VIP group: guaranteed 30% returns a month.",
            persona="a fake 'market expert' running a VIP trading group called 'Alpha Bulls Club'",
            goal="get the user to invest in a fake trading app and keep adding money to 'unlock' withdrawals",
            tactics="guaranteed returns, fake testimonials, fake profit dashboard, FOMO ('only 3 seats left'), withdrawal 'tax' that must be paid first",
        ),
    ]
}


def scenario_ids() -> list[str]:
    return list(SCENARIOS)
