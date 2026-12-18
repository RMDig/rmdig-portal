// The SAR Team Participation Agreement (AvServ plan 81 §4, D5): one version
// as the portal presents it. Its text is counsel's (plan 81 P7).
export interface ParticipationAgreement {
  /** 1, 2, 3…: a new number for every change to the text or the assent. */
  version: number;
  /** Markdown. «Team name» is replaced by the team's name when shown. */
  text: string;
  /** The sentence the signer confirms by ticking the box. */
  assent: string;
}
