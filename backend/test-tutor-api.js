async function testTutorAPI() {
    const baseUrl = "http://localhost:3000";
    const origin = "http://localhost:3001";

    console.log("開始測試 Tutor HTTP API...\n");

    // Step 1：建立匿名 Session
    console.log("Step 1：建立匿名 Session...");

    const sessionResponse = await fetch(
        `${baseUrl}/api/session/anonymous`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Origin": origin
            },
            body: JSON.stringify({})
        }
    );

    console.log("Session HTTP Status:", sessionResponse.status);

    const sessionData = await sessionResponse.json();

    if (!sessionResponse.ok) {
        console.log("建立 Session 失敗：");
        console.log(JSON.stringify(sessionData, null, 2));
        return;
    }

    const setCookie = sessionResponse.headers.get("set-cookie");

    if (!setCookie) {
        console.log("錯誤：沒有取得 Session Cookie");
        return;
    }

    const cookie = setCookie.split(";")[0];

    console.log("匿名 Session 建立成功！\n");

    // Step 2：呼叫 Tutor API
    console.log("Step 2：呼叫 Tutor API...");

    const question = "如果一元二次方程式 x² - 5x + 6 = 0，應該怎麼解？";

    const response = await fetch(`${baseUrl}/api/tutor`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": origin,
            "Cookie": cookie
        },
        body: JSON.stringify({
            stage: "start",
            subject: "數學",
            original_question: question,
            message: question,
            input_type: "text",
            tutor_history: []
        })
    });

    console.log("Tutor HTTP Status:", response.status);

    const data = await response.json();

    console.log("\nAPI 回傳結果：");
    console.log(JSON.stringify(data, null, 2));

    console.log("\n欄位格式檢查：");
    console.log("success:", data.success === true);
    console.log("message:", typeof data.message === "string");
    console.log("question:", typeof data.question === "string");
    console.log("conversation_end:", typeof data.conversation_end === "boolean");
    console.log("demo_mode:", data.demo_mode === false);
}

testTutorAPI().catch((error) => {
    console.error("HTTP API 測試發生錯誤：", error.message);
});
