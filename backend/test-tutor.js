
require("dotenv").config();

const { callTutor } = require("./src/services/aiClient");

async function testTutor() {
    console.log("開始測試 Tutor...\n");

    const result = await callTutor({
        stage: "followup",
        tutor_round: 2,
        subject: "數學",
        original_question: "如果一元二次方程式 x² - 5x + 6 = 0，應該怎麼解？",
        message: "是 -2 和 -3。",
        input_type: "text",
        tutor_question: "那你可以告訴我，這兩個數字分別是多少嗎？",
        tutor_history: [
            {
                role: "user",
                content: "如果一元二次方程式 x² - 5x + 6 = 0，應該怎麼解？"
            },
            {
                role: "assistant",
                content: "我們可以先嘗試因式分解法。你覺得要找哪兩個數字？"
            },
            {
                role: "user",
                content: "應該是找兩個數字，相乘等於 6，相加等於 -5。"
            },
            {
                role: "assistant",
                content: "沒錯！那你可以告訴我，這兩個數字分別是多少嗎？"
            },
            {
                role: "user",
                content: "是 -2 和 -3。"
            }
        ]
    });

    console.log("Tutor 回傳結果：");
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
        "demo_mode:",
        result.demo_mode === false
    );
}

testTutor().catch((error) => {
    console.error("Tutor 測試失敗：", error.message);
});
