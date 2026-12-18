import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";

export interface LegalHoldsStaffEmailProps {
  /** `setAt` already formatted for display (Mountain time). */
  holds: Array<{ orgName: string; kind: string; reason: string; setAt: string; setBy: string | null }>;
  pageUrl: string;
}

// Each Monday, to rmdig admins, while any legal hold is open (AvServ plan 81
// D4): a hold keeps data the portal would otherwise delete, so a forgotten one
// shows up here instead of keeping it quietly.
export default function LegalHoldsStaffEmail({ holds, pageUrl }: LegalHoldsStaffEmailProps) {
  const one = holds.length === 1;
  return (
    <Html>
      <Head />
      <Preview>{one ? "1 legal hold is open" : `${holds.length} legal holds are open`}</Preview>
      <Body style={body}>
        <Container style={container}>
          <Heading style={heading}>Open legal holds</Heading>
          <Text style={paragraph}>
            {one ? "This hold is" : "These holds are"} keeping SAR records the portal would otherwise delete:
          </Text>
          {holds.map((h, i) => (
            <Text key={i} style={item}>
              <strong>{h.orgName}</strong>: {h.kind}. Set {h.setAt}
              {h.setBy ? ` by ${h.setBy}` : ""}. Reason: {h.reason}
            </Text>
          ))}
          <Text style={paragraph}>
            Release any hold that&apos;s no longer needed, with the reason. This email repeats each Monday while a hold is open.
          </Text>
          <Section style={buttonContainer}>
            <Link href={pageUrl} style={button}>
              Open legal holds
            </Link>
          </Section>
          <Hr style={hr} />
          <Text style={muted}>You&apos;re receiving this because you&apos;re an rmdig administrator.</Text>
        </Container>
      </Body>
    </Html>
  );
}

const body = { backgroundColor: "#fafafa", fontFamily: "Helvetica, Arial, sans-serif" };
const container = {
  margin: "40px auto",
  padding: "32px",
  backgroundColor: "#ffffff",
  borderRadius: "8px",
  maxWidth: "560px",
};
const heading = { fontSize: "24px", fontWeight: "600", color: "#171717", margin: "0 0 16px" };
const paragraph = { fontSize: "16px", lineHeight: "24px", color: "#404040", margin: "16px 0" };
const item = { fontSize: "16px", lineHeight: "24px", color: "#404040", margin: "4px 0 4px 16px" };
const buttonContainer = { textAlign: "center" as const, margin: "32px 0" };
const button = {
  display: "inline-block",
  padding: "12px 24px",
  backgroundColor: "#171717",
  color: "#ffffff",
  borderRadius: "6px",
  fontSize: "16px",
  fontWeight: "500",
  textDecoration: "none",
};
const hr = { borderColor: "#e5e5e5", margin: "32px 0" };
const muted = { fontSize: "14px", lineHeight: "20px", color: "#737373" };
