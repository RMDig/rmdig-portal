// The AvAI operator check: the dead-man's switch that texts the company's owner
// and, only if the owner goes silent, the named successors (AvServ plan 42 /
// 42a; `avserv switch`). Its own toll-free number on its own Twilio account,
// under its own toll-free verification (avserv-ops
// docs/a2p/switch-tfv-submission.md). This is not the AvAI alert program on
// /sms: those messages go only to emergency contacts that app users designate.
//
// The samples below are the TFV's filed samples, which are AvServ
// internal/opswitch/testdata/messages.golden with the test name replaced by
// "Jane Doe". If the golden file changes, the filing and these change together.

export const OPERATOR_CHECK_PROGRAM_NAME = "AvAI operator check";

// The switch's toll-free sending number (switch Twilio account).
export const OPERATOR_CHECK_SENDER_NUMBER = "+1 (833) 551-1117";

export const OPERATOR_CHECK_EMAIL = "ops@rmdig.ai";

export const OPERATOR_CHECK_SAMPLES = {
  operatorPing:
    "AvAI ops: no sign of you for 1 day(s). If you're OK, reply OK 4821. To pause checks, reply AWAY 7d 4821. - RMDig",
  successorDay5:
    "AvAI ops: Jane Doe has not responded for 5 days. Please try to reach them. Reply ACK 9034 once you have. - RMDig",
  successorDay7:
    "AvAI ops: Jane Doe silent 7 days. AvAI users now see a team-unavailable notice. Please open your sealed envelope. Reply ACK 9034. - RMDig",
  standDown: "AvAI ops: Jane Doe is back in touch. No action needed. Thank you. - RMDig",
  enrollmentTest: "AvAI ops: test message from the operator check. No action needed. - RMDig",
} as const;

// The blank written-consent form every successor signs before enrollment. The
// TFV's opt-in image is this form; keep the two identical.
export const OPERATOR_CHECK_CONSENT_FORM = `AvAI operator check: consent to receive text messages

Sender: AvAI, operated by Rocky Mountain Digerati, LLC (www.rmdig.ai)

I agree to serve as a successor for the AvAI safety service and to receive
automated text messages and emails from the AvAI operator check at the
phone number and email below.

What you will receive:
- A one-time test message when you are enrolled.
- Drill messages, about once a year.
- Only if the operator stops responding for 5 days or more: messages asking
  you to try to reach them and, later, to open your sealed envelope.
  You answer with a short code, for example "ACK 9034".

Messages never contain links. Message frequency is low and event-driven.
Message and data rates may apply. Reply STOP at any time to opt out, or ask
the operator to remove you. Text HELP for help, or write to ops@rmdig.ai.
Your number is used only for these messages and is never shared for marketing.
Privacy: https://rmdig.ai/privacy

Name: ______________________   Mobile: ______________________
Email: _____________________
Signature: _________________   Date: ________________________`;
