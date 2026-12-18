import type { ParticipationAgreement } from "./types";

// The Participation Agreement version this build presents. Null until counsel's
// text lands (AvServ plan 81 P7): until then no real team can be approved or
// reactivated, because checklist item 5 has nothing to accept.
//
// [COUNSEL]: counsel supplies `text` and `assent` in P7. Publishing a new
// version means a higher `version` here; every live team is then asked to
// accept it, and staff are paged daily for each that hasn't (plan 81 §4).
export const PUBLISHED_PARTICIPATION_AGREEMENT: ParticipationAgreement | null = null;
