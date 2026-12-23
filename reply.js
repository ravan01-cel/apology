export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { choice, note, timestamp } = req.body || {};
    const label =
      choice === "talk"
        ? "I hear you. Let's talk."
        : "I need a little more time.";

    const summary = {
      choice: label,
      note: note ? String(note).slice(0, 2000) : "",
      timestamp: timestamp || new Date().toISOString(),
    };

    // Always visible in Vercel Dashboard -> Project -> Logs
    console.log("[APOLOGY_RESPONSE]", JSON.stringify(summary));

    // Optional instant push notification via ntfy.sh / Discord / Slack webhook
    const webhookUrl = process.env.WEBHOOK_URL;
    if (webhookUrl) {
      const text = `Her response: ${summary.choice}${
        summary.note ? `\n\nMessage: "${summary.note}"` : ""
      }`;

      if (webhookUrl.includes("ntfy.sh")) {
        await fetch(webhookUrl, {
          method: "POST",
          headers: { Title: "She responded on your site" },
          body: text,
        });
      } else {
        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: text, text }),
        });
      }
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("[APOLOGY_RESPONSE_ERROR]", err);
    return res.status(500).json({ error: "Failed to record response" });
  }
}
