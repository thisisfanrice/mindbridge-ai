
require("dotenv").config();

async function testGemini() {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL;

    if (!apiKey || !model) {
        throw new Error("Missing Gemini API configuration");
    }

    const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [
                    {
                        role: "user",
                        content: "請用繁體中文回答：你好，請簡單介紹你自己。",
                    },
                ],
            }),
        }
    );

    const data = await response.json();

    if (!response.ok) {
        console.error("API status:", response.status);
        console.error("API error:", data);
        return;
    }

    console.log("Gemini 回覆：");
    console.log(data.choices?.[0]?.message?.content);
}

testGemini().catch((error) => {
    console.error("測試失敗：", error.message);
});
