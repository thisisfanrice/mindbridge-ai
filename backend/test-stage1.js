
require("dotenv").config();

const { callStage1 } = require("./src/services/aiClient");

async function testStage1() {
    console.log("開始測試 Stage 1...\n");

    const result = await callStage1({
        mood_score: 2,
        stress_score: 4,
        sleep_score: 2,
        energy_score: 2,
        journal_text:
            "最近課業和專題讓我有點喘不過氣，常常覺得時間不夠用。",
        input_type: "text",
    });

    console.log("Stage 1 回傳結果：");
    console.log(JSON.stringify(result, null, 2));

    console.log("\n欄位格式檢查：");

    console.log(
        "safety_escalation:",
        typeof result.safety_escalation === "boolean"
    );

    console.log(
        "summary_state:",
        typeof result.summary_state === "string"
    );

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
        "demo_mode:",
        result.demo_mode === false
    );
}

testStage1().catch((error) => {
    console.error("Stage 1 測試失敗：", error.message);
});
