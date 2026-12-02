
require("dotenv").config();

const { callStage2 } = require("./src/services/aiClient");

async function testStage2() {
    console.log("開始測試 Stage 2...\n");

    // 模擬使用者與 AI 已經進行過一輪對話
    const messages = [
        {
            role: "user",
            content: "最近課業和專題讓我很有壓力，覺得時間不夠用。"
        },
        {
            role: "assistant",
            content: "聽起來你最近同時面對不少事情，讓你感到疲憊。最讓你有壓力的是哪一部分呢？"
        },
        {
            role: "user",
            content: "應該是專題吧，我怕自己做不好，也怕拖累組員。"
        }
    ];

    const result = await callStage2({
        conversation_id: "test-conversation-001",
        user_message: "應該是專題吧，我怕自己做不好，也怕拖累組員。",
        input_type: "text",
        messages,
        conversation_turn: 2
    });

    console.log("Stage 2 回傳結果：");
    console.log(JSON.stringify(result, null, 2));

    console.log("\n欄位格式檢查：");

    console.log(
        "message:",
        typeof result.message === "string"
    );

    console.log(
        "question:",
        typeof result.question === "string"
    );

    console.log(
        "conversation_end:",
        typeof result.conversation_end === "boolean"
    );

    console.log(
        "safety_escalation:",
        typeof result.safety_escalation === "boolean"
    );

    console.log(
        "demo_mode:",
        result.demo_mode === false
    );
}

testStage2().catch((error) => {
    console.error("Stage 2 測試失敗：", error.message);
});
