/**
 * อ่านเลขมิเตอร์น้ำจากรูปถ่ายด้วย Claude (vision) — ใช้โดย POST /api/meter-read ใน local-server.mjs
 *
 * ทำไมต้องใช้ AI: ทดลองกับรูปมิเตอร์จริงแล้ว OCR ในเครื่อง (Tesseract) อ่านถูก 0 จาก 36 วิธี — ตัวเลขเป็นลูกกลิ้งสีดำ/แดงบนพื้นเงา
 * ค่าใช้จ่าย: คิดตามจำนวนรูป (~ไม่กี่สตางค์ถึงไม่กี่บาท/รูป ตามรุ่นที่เลือก) · ต้องมีอินเทอร์เน็ต · รูปถูกส่งไป Anthropic เฉพาะตอนกดอ่านมิเตอร์
 *
 * ตั้งค่า (ตัวแปรสภาพแวดล้อมของเซิร์ฟเวอร์ — ห้ามใส่ในโค้ด/git):
 *   ANTHROPIC_API_KEY   คีย์ API (ไม่ตั้ง = ปุ่มกล้องแจ้งว่ายังไม่เปิดใช้ ผู้ใช้พิมพ์เลขเองได้ตามเดิม)
 *   TKT_AI_MODEL        รุ่นที่ใช้ (ค่าเริ่มต้น claude-opus-5-5 · ถูกกว่า: claude-haiku-5-5 / claude-sonnet-5-5)
 *   ANTHROPIC_BASE_URL  (ใช้ตอนทดสอบกับเซิร์ฟเวอร์จำลอง)
 * แพ็กเกจ @anthropic-ai/sdk อยู่ใน tools/package.json (npm install --omit=dev ในโฟลเดอร์ tools) — โหลดเมื่อมีคนกดอ่านครั้งแรกเท่านั้น
 */

const MODEL = () => process.env.TKT_AI_MODEL || "claude-opus-5-5";
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const SYSTEM = `You read mechanical water-meter registers from a photo taken by a utility worker.
The register is a row of rolling drums. The BLACK-background (or black-digit) drums show whole cubic metres - these are the reading.
RED drums / red digits / the dial hands show fractions of a cubic metre - IGNORE them completely.
Return only the whole-number digits left to right, keeping leading zeros exactly as shown (e.g. "001616").
Rules:
- If any whole-number drum is between two digits, blurred, glared, cut off, or you cannot see the whole row, set readable=false or confidence="low" and say why in "issue" (one short Thai sentence).
- Never guess or complete a digit you cannot see. A wrong reading becomes a wrong bill; "not readable" is always better than a guess.
- confidence="high" only when every whole-number drum is clear and fully inside one digit position.
- If the image is not a water meter at all, readable=false.`;

const SCHEMA = {
  type: "object",
  properties: {
    readable: { type: "boolean" },
    digits: { type: "string", description: "whole-number drum digits only, left to right, leading zeros kept; empty if not readable" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    issue: { type: "string", description: "short Thai sentence if not readable or not sure, otherwise empty" }
  },
  required: ["readable", "digits", "confidence", "issue"],
  additionalProperties: false
};

export function createMeterReader() {
  let clientPromise = null;
  const getClient = () => (clientPromise ??= import("@anthropic-ai/sdk").then(m => new (m.default || m.Anthropic)({ timeout: 40_000, maxRetries: 1 })));

  const configured = () => Boolean(process.env.ANTHROPIC_API_KEY);

  // รูปต้องเป็น JPEG/PNG จริง (ตรวจไบต์แรก) และไม่ใหญ่เกินกำหนด
  function checkImage(b64) {
    if (typeof b64 !== "string" || !/^[A-Za-z0-9+/=]+$/.test(b64)) return null;
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 1000 || buf.length > MAX_IMAGE_BYTES) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
    return null;
  }

  /** @returns {Promise<{status:number, body:object}>} */
  async function read(imageB64) {
    if (!configured()) return { status: 503, body: { ok: false, error: "ai_not_configured" } };
    const mediaType = checkImage(imageB64);
    if (!mediaType) return { status: 400, body: { ok: false, error: "bad_image" } };

    let client;
    try { client = await getClient(); } catch (e) {
      console.error("โหลด @anthropic-ai/sdk ไม่ได้ (ต้อง npm install ในโฟลเดอร์ tools):", e.message);
      return { status: 503, body: { ok: false, error: "ai_not_configured" } };
    }
    const model = MODEL();
    const request = {
      model,
      max_tokens: 600,
      system: SYSTEM,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: imageB64 } },
          { type: "text", text: "Read the whole-number digits of this water meter." }
        ]
      }],
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } }
    };
    // Opus: ถ้าระบบความปลอดภัยปฏิเสธ ให้ Anthropic ส่งต่อรุ่นสำรองฝั่งเซิร์ฟเวอร์ (ไม่ต้องจัดการเอง)
    const useFallback = /^claude-opus-5/.test(model);
    try {
      const msg = useFallback
        ? await client.beta.messages.create({ ...request, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
        : await client.messages.create(request);
      if (msg.stop_reason === "refusal") return { status: 200, body: { ok: true, readable: false, digits: "", confidence: "low", issue: "AI ไม่รับอ่านรูปนี้ — ลองถ่ายใหม่หรือพิมพ์เลขเอง" } };
      if (msg.stop_reason === "max_tokens") return { status: 502, body: { ok: false, error: "ai_failed" } };
      const text = (msg.content || []).filter(b => b.type === "text").map(b => b.text).join("");
      let out;
      try { out = JSON.parse(text); } catch (e) { return { status: 502, body: { ok: false, error: "ai_failed" } }; }
      const digits = String(out.digits || "").replace(/\D/g, "");
      const readable = out.readable === true && digits.length >= 1 && digits.length <= 9;
      const confidence = ["high", "medium", "low"].includes(out.confidence) ? out.confidence : "low";
      return { status: 200, body: { ok: true, readable, digits: readable ? digits : "", confidence: readable ? confidence : "low", issue: String(out.issue || "").slice(0, 200), model: msg.model || model } };
    } catch (e) {
      const status = e?.status;
      console.error("เรียก AI อ่านมิเตอร์ไม่สำเร็จ:", e?.name, status || "", String(e?.message || "").slice(0, 200));
      if (status === 401 || status === 403) return { status: 503, body: { ok: false, error: "ai_not_configured" } };   // คีย์ผิด/หมดสิทธิ์: บอกผู้ใช้แค่ว่ายังใช้ไม่ได้
      if (status === 429 || status === 529) return { status: 503, body: { ok: false, error: "ai_busy" } };
      return { status: 502, body: { ok: false, error: "ai_failed" } };
    }
  }

  return { read, configured };
}
