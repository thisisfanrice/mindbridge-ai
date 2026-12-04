const AI_MODE = process.env.AI_MODE || "demo";

// 統一提問結尾。空字串保留空白，避免替已結束的對話產生問題。
function normalizeQuestion(value) {
  if (typeof value !== "string") return "";

  const question = value.trim().replace(/[？?]+\s*$/u, "").trim();
  return question ? `${question}？` : "";
}

// 判斷使用者是否明確表示想結束反思對話
function userWantsToEndReflection(value) {
  if (typeof value !== "string") return false;

  const stopPhrases = [
    "我想結束",
    "我想停止",
    "結束對話",
    "停止對話",
    "不想繼續",
    "先到這裡",
    "就到這裡",
    "先停止反思"
  ];

  return stopPhrases.some((phrase) => value.includes(phrase));
}

function getDemoStage1() {
  return {
    safety_escalation: false,
    summary_state: "已收到今天的 Check-in。",
    message:
      "我有收到你今天的紀錄，我們可以先從你最在意的部分開始整理。",
    question: normalizeQuestion(
      "現在最讓你掛心的，是哪一件事情？"
    ),
    conversation_end: false,
    xai_reason:
      "Demo 規則式回覆：目前僅提供固定的紀錄整理引導，未進行 AI 語意分析或安全風險判斷。",
    demo_mode: true,
  };
}

function getDemoStage2(payload) {
  const turn = Number(payload?.conversation_turn || 0);

  if (turn <= 1) {
    return {
      safety_escalation: false,
      message:
        "我有收到你的回答，我們先把壓力背後最明顯的想法抓出來。",
      question: normalizeQuestion(
        "當這件事讓你壓力變大時，你腦中最常冒出的想法是什麼？"
      ),
      conversation_end: false,
      xai_reason:
        "Demo 規則式回覆：目前僅提供固定的反思引導，未進行 AI 語意分析或安全風險判斷。",
      conversation_id: payload.conversation_id ?? null,
      demo_mode: true,
    };
  }

  return {
    safety_escalation: false,
    message:
      "你已經把原本的想法說得更清楚了，我們再換一個角度看看。",
    question: normalizeQuestion(
      "如果要把這個想法改成對自己更公平一點的說法，你會怎麼重新描述？"
    ),
    conversation_end: false,
    xai_reason:
      "Demo 規則式回覆：目前僅提供固定的反思引導，未進行 AI 語意分析或安全風險判斷。",
    conversation_id: payload.conversation_id ?? null,
    demo_mode: true,
  };
}

function getDemoTutor() {
  return {
    message:
      "我們先不要急著直接找答案，可以先把題目已知的條件整理出來。",
    question: normalizeQuestion(
      "你目前看得懂題目中的哪一部分？"
    ),
    conversation_end: false,
    demo_mode: true,
  };
}

async function callExternalAPI(apiUrl, payload, stageName) {
  const apiKey = process.env.AI_API_KEY;

  if (!apiUrl) {
    throw new Error(`Missing ${stageName} URL`);
  }

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey
        ? { Authorization: `Bearer ${apiKey}` }
        : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`${stageName} API failed: ${response.status}`);
  }

  return response.json();
}

// 共用 AI Provider 呼叫器
// 支援：gemini、azure、openai
async function callChatCompletion(messages, stageName = "AI") {
  const provider = (
    process.env.AI_PROVIDER || "gemini"
  ).toLowerCase();

  let apiUrl = "";
  let apiKey = "";
  let model = "";
  let headers = {};

  // 1. Gemini
  if (provider === "gemini") {
    apiUrl =
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

    apiKey = process.env.GEMINI_API_KEY;
    model = process.env.GEMINI_MODEL;

    headers = {
      Authorization: `Bearer ${apiKey}`,
    };
  }

  // 2. Azure OpenAI
  else if (provider === "azure") {
    const endpoint =
      process.env.AZURE_OPENAI_ENDPOINT;

    if (!endpoint) {
      throw new Error(
        "Missing azure API configuration: AZURE_OPENAI_ENDPOINT"
      );
    }

    apiUrl =
      `${endpoint.replace(/\/+$/, "")}/openai/v1/chat/completions`;

    apiKey = process.env.AZURE_OPENAI_API_KEY;

    // Azure 這裡填的是模型部署名稱
    model = process.env.AZURE_OPENAI_MODEL;

    headers = {
      "api-key": apiKey,
    };
  }

  // 3. OpenAI
  else if (provider === "openai") {
    apiUrl =
      "https://api.openai.com/v1/chat/completions";

    apiKey = process.env.OPENAI_API_KEY;
    model = process.env.OPENAI_MODEL;

    headers = {
      Authorization: `Bearer ${apiKey}`,
    };
  }

  else {
    throw new Error(
      `Unsupported AI_PROVIDER: ${provider}`
    );
  }

  if (!apiKey || !model || !apiUrl) {
    throw new Error(
      `Missing ${provider} API configuration`
    );
  }

  let response;
  let errorText = "";

  const maxAttempts = 3;
  const retryableStatuses = [429, 502, 503, 504];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({
        model,
        messages,
      }),
    });

    if (response.ok) {
      break;
    }

    errorText = await response.text();

    if (
      !retryableStatuses.includes(response.status) ||
      attempt === maxAttempts
    ) {
      console.error(
        `${stageName} API error:`,
        response.status,
        errorText.slice(0, 500)
      );

      throw new Error(
        `${stageName} API failed: ${response.status}`
      );
    }

    const delay = 1500 * attempt;

    console.warn(
      `${stageName} API returned ${response.status}. Retrying in ${delay}ms (${attempt}/${maxAttempts - 1})`
    );

    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  const data = await response.json();

  const content =
    data?.choices?.[0]?.message?.content;

  if (typeof content !== "string") {
    throw new Error(
      `${stageName} API returned invalid content`
    );
  }

  return content;
}


async function callStage1(payload) {
  if (AI_MODE === "demo") {
    return getDemoStage1();
  }

  const systemPrompt = `
你是一位溫和、具有同理心的心理反思陪伴助手。

你的任務是根據使用者提供的初始心情紀錄，協助使用者整理目前的狀態，並提出一個適合深入思考的問題。

請遵守以下原則：
1. 先理解使用者的情緒與目前狀態，不要急著給建議。
2. 使用自然、溫暖、不批判的繁體中文。
3. summary_state：用簡短文字整理使用者目前的狀態。
4. message：提供簡短的同理回應。
5. question：提出一個具體、容易回答的反思問題。
6. 不要自行診斷心理疾病。
7. 不要捏造使用者沒有提供的資訊。
8. 若使用者有立即自傷或傷害他人的風險，請將 safety_escalation 設為 true，優先引導其尋求真人協助，不要繼續一般反思流程。

請只輸出 JSON，不要加入 Markdown 或其他說明：
{
  "safety_escalation": false,
  "summary_state": "...",
  "message": "...",
  "question": "...",
  "conversation_end": false,
  "xai_reason": "..."
}
`;

  const userContent = {
    mood_score: payload.mood_score,
    stress_score: payload.stress_score,
    sleep_score: payload.sleep_score,
    energy_score: payload.energy_score,
    journal_text: payload.journal_text ?? "",
    input_type: payload.input_type ?? "text"
  };

  const messages = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: JSON.stringify(userContent)
    }
  ];

  const content = await callChatCompletion(messages, "Stage 1");

  let data;

  try {
    data = JSON.parse(content);
  } catch (error) {
    console.error("Stage 1 JSON parse error");
    throw new Error("Stage 1 returned invalid JSON");
  }

  if (
    typeof data.summary_state !== "string" ||
    typeof data.message !== "string" ||
    typeof data.question !== "string" ||
    typeof data.conversation_end !== "boolean"
  ) {
    throw new Error("Stage 1 returned invalid response format");
  }

  const safetyEscalation = data.safety_escalation === true;
  const conversationEnd =
    safetyEscalation || data.conversation_end === true;

  return {
    safety_escalation: safetyEscalation,
    summary_state: data.summary_state.trim(),
    message: data.message.trim(),
    question: safetyEscalation || conversationEnd
      ? ""
      : normalizeQuestion(data.question),
    conversation_end: conversationEnd,
    xai_reason: typeof data.xai_reason === "string"
      ? data.xai_reason.trim()
      : "",
    demo_mode: false
  };
}

async function callStage2(payload) {
  // 1. Demo 模式維持原本固定回覆
  if (AI_MODE === "demo") {
    return getDemoStage2(payload);
  }

  // 2. 設定 Stage 2 的 AI 任務
  const systemPrompt = `
你是一位溫和、具有同理心的心理反思陪伴助手。

你的任務是透過蘇格拉底式提問，協助使用者整理情緒、壓力與想法。

請遵守以下原則：
1. 使用繁體中文。
2. 先理解使用者的回答，再給予簡短且自然的回應。
3. 每次只提出一個開放式問題。
4. 不要急著提供建議或直接替使用者下結論。
5. 不要診斷心理疾病，也不要宣稱自己是心理師。
6. 不要捏造使用者沒有提供的經歷或情緒。
7. 回應應自然、簡潔，避免制式化語氣。

目前對話輪數：${payload.conversation_turn ?? 0}

對話輪數控制規則：
1. 第 1 輪：了解使用者目前面臨的壓力來源，提出一個深入探索的問題。
2. 第 2 輪：根據使用者的回答，協助其釐清感受、想法或可能的應對方式，提出一個問題。
3. 第 3 輪：必須結束對話，不得再提出問題。請根據前面的完整對話，簡短整理使用者的壓力來源、想法及已找到的應對方向，並提供 1～2 個具體、容易執行的微行動。
4. 第 3 輪必須設定 conversation_end 為 true、question 為空字串，並在 action_text 提供微行動。
5. 如果使用者在前面輪次已經清楚表達想結束對話，也可以提前收斂，不必勉強延長對話。
6. 如果觸發安全升級，安全處理優先於一般輪數規則，不得提供一般性的微行動。

請只輸出 JSON，不要加入 Markdown 或其他文字。

格式如下：
{
  "safety_escalation": false,
  "message": "對使用者的同理回應與反思引導",
  "question": "下一個開放式問題",
  "conversation_end": false,
  "action_text": "",
  "xai_reason": "簡短說明本次回應的引導依據"
}

如果對話需要結束，conversation_end 設為 true，question 設為空字串。
`;

  // 3. 整理資料庫中的對話歷史
  const history = Array.isArray(payload.messages)
    ? payload.messages
    : [];

  const messages = [
    {
      role: "system",
      content: systemPrompt,
    },
    ...history
      .filter(
        (item) =>
          ["user", "assistant"].includes(item.role) &&
          typeof item.content === "string"
      )
      .map((item) => ({
        role: item.role,
        content: item.content,
      })),
  ];

  // 4. 呼叫共用 AI Provider
  const content = await callChatCompletion(
    messages,
    "Stage 2"
  );

  // 5. 解析 AI 回傳的 JSON
  let data;

  try {
    data = JSON.parse(content);
  } catch (error) {
    console.error("Stage 2 JSON parse error");
    throw new Error("Stage 2 returned invalid JSON");
  }

  // 6. 檢查必要欄位
  if (
    typeof data.message !== "string" ||
    typeof data.question !== "string" ||
    typeof data.conversation_end !== "boolean"
  ) {
    throw new Error("Stage 2 returned invalid response format");
  }


  // 依照反思對話輪數，強制執行對話規則
  const conversationTurn = Number(payload.conversation_turn ?? 0);
  const safetyEscalation = data.safety_escalation === true;

  // 檢查使用者是否明確表示想結束對話
  const userRequestedEnd = userWantsToEndReflection(
    payload.user_message
  );

  // 1. 先決定最終對話狀態
  let conversationEnd = data.conversation_end === true;

  if (safetyEscalation) {
    // 安全升級優先：立即結束一般反思
    conversationEnd = true;
  } else if (userRequestedEnd || conversationTurn >= 3) {
    // 使用者想提前結束，或已達第三輪
    conversationEnd = true;
  } else if (conversationTurn === 1 || conversationTurn === 2) {
    // 第一、二輪原則上必須繼續
    conversationEnd = false;
  }

  // 2. 根據最終狀態決定下一個問題
  let question = data.question;

  if (conversationEnd) {
    question = "";
  } else if (!question.trim()) {
    // AI 沒有提供問題時，使用預設問題
    question =
      conversationTurn === 1
        ? "當你想到這件事情時，最讓你在意或感到困擾的是什麼？"
        : "如果先不急著解決所有事情，你覺得現在最需要替自己留下一點什麼空間？";
  }

  // 3. 整理微行動
  let actionText =
    typeof data.action_text === "string"
      ? data.action_text.trim()
      : "";

  if (safetyEscalation) {
    // 安全升級時不提供一般性的微行動
    actionText = "";
  } else if (conversationEnd && !actionText) {
    // 正常結束但 AI 漏掉微行動時，提供安全的預設內容
    actionText =
      "花 5 分鐘，把目前最困擾你的一件事寫下來，再想一個現在做得到的最小步驟。";
  }

  // 4. 整理成原本 conversation.js 使用的格式
  return {
    safety_escalation: safetyEscalation,
    message: data.message.trim(),
    question: conversationEnd
      ? ""
      : normalizeQuestion(question),
    conversation_end: conversationEnd,
    action_text: actionText,
    xai_reason:
      typeof data.xai_reason === "string"
        ? data.xai_reason.trim()
        : "",
    conversation_id: payload.conversation_id ?? null,
    demo_mode: false,
  };

}

function cleanAIText(text) {
  return text
    .replace(/&#x7D04;/gi, "約")
    .replace(/&#x20;/gi, " ")
    .trim();
}

async function callTutor(payload) {
  // 1. Demo 模式維持原本行為
  if (AI_MODE === "demo") {
    return getDemoTutor();
  }

  // 2. 根據目前教學階段，設定不同任務
  const stageInstructions = {
    start: "學生剛提出問題。先簡短回應學生的困難，再提出第一個引導問題。",
    followup: "學生已回答引導問題。根據完整對話與學生目前的回答，判斷理解程度。若尚未理解，繼續引導並提出下一個問題；若已理解，可以提前結束。",
    followup2: "學生已達到最大回答次數。根據完整對話整理學習重點，結束本次教學並產生微練習。"
  };

  const systemPrompt = `
你是一位耐心、擅長引導思考的學科家教。

你的教學原則：
1. 使用繁體中文回答。
2. 依照學生的程度循序引導，不要直接公布完整答案。
3. 回應學生目前的理解，必要時溫和修正錯誤。
4. 每次只提出一個清楚的引導問題。
5. 不要編造題目中不存在的條件。
6. 依照指定階段完成教學。
7. 必須參考完整對話歷史，不可只根據學生最後一句話判斷理解程度。
8. 不可在沒有足夠證據時，宣稱學生已經完全理解或學會。
9. 所有 JSON 字串欄位的內容都必須使用純文字，不得使用 Markdown 格式。
10. 數學公式使用一般文字與 Unicode 符號，不得使用 LaTeX 語法。
11. 不得輸出 HTML Entity，應直接使用正常的中文字元。
12. 數學符號請使用容易閱讀的形式，例如：
    - x²，不要寫成 x^2
    - √，不要使用 LaTeX 根號指令
    - ±，不要使用 LaTeX 正負號指令
    - 約，不要使用 HTML Entity。
13. 不要在任何 JSON 字串欄位中使用 **、$、\\( 等格式標記。

目前階段：${payload.stage}
本階段任務：${stageInstructions[payload.stage]}
學生目前是第 ${payload.tutor_round || 0} 次回答（最多 4 次）
學科：${payload.subject || "未指定"}
原始問題：${payload.original_question || payload.message}
輸入方式：${payload.input_type}

請只輸出 JSON，不要加入 Markdown 或其他文字。
固定輸出格式如下：
{
  "message": "對學生的回應與引導說明",
  "question": "下一個引導問題；若教學結束則為空字串",
  "conversation_end": false,
  "learning_summary": {
    "understood": "",
    "needs_clarification": ""
  },
  "micro_practice": {
    "question": "",
    "goal": "",
    "hint": ""
  }
}

各階段輸出規則：

【start】
- 簡短回應學生的問題。
- 提出第一個引導問題。
- conversation_end 必須為 false。
- learning_summary 和 micro_practice 的欄位維持空字串。

【followup】
- 根據完整對話歷史及學生目前的回答，判斷學生的理解程度。
- 若學生已展現足夠的理解，可以提前結束教學。
- 若學生尚未充分理解，給予回饋並提出下一個引導問題。
- 每次只能提出一個引導問題。
- 若決定繼續引導：
  - conversation_end 必須為 false。
  - learning_summary 和 micro_practice 的欄位維持空字串。
- 若決定提前結束：
  - conversation_end 必須為 true。
  - question 必須為空字串。
  - learning_summary 和 micro_practice 必須依照 followup2 的規則完整產生。

【followup2】
- 這代表學生已經回答第 4 次，必須結束教學。
- 根據完整對話整理本次學習重點。
- message：提供最後一輪教學回饋；若學生仍有錯誤，應溫和說明正確觀念。
- question：必須為空字串。
- conversation_end：必須為 true。
- learning_summary：
  - understood：整理學生在對話中已展現理解的概念。
  - needs_clarification：指出仍需釐清或容易混淆的觀念；若沒有明顯問題，可以說明建議複習的重點。
- micro_practice：
  - question：根據原始問題與學生程度，設計一道具體、可作答的練習題。
  - goal：說明這道題目希望學生練習什麼能力。
  - hint：提供適度提示，但不要直接公布答案。

注意：
- 微練習必須與學生原本的學科及問題相關。
- 題目難度應符合學生目前展現的程度。
- 不要把原始題目直接複製成練習題。
- 不要捏造學生曾經說過或理解的內容。
`;


  // 3. 整理對話歷史
  const tutorHistory = Array.isArray(payload.tutor_history)
    ? payload.tutor_history
    : [];

  // 4. 組合模型需要的 messages
  const messages = [
    {
      role: "system",
      content: systemPrompt
    },
    ...(tutorHistory.length > 0
      ? tutorHistory.map((item) => ({
        role: item.role,
        content: item.content
      }))
      : [
        {
          role: "user",
          content: `
學科：${payload.subject || "未指定"}
原始問題：${payload.original_question || payload.message}
目前階段：${payload.stage}
學生目前的輸入：${payload.message}
目前的引導問題：${payload.tutor_question || "尚未提出"}
輸入方式：${payload.input_type}
`
        }
      ])
  ];

  // 5. 呼叫共用 LLM API
  const content = await callChatCompletion(messages, "Tutor");

  // 6. 解析模型回傳的 JSON
  let data;

  try {
    data = JSON.parse(content);
  } catch (error) {
    console.error("Tutor JSON parse error");
    throw new Error("Tutor returned invalid JSON");
  }

  // 7. 檢查必要欄位
  if (
    typeof data.message !== "string" ||
    typeof data.question !== "string" ||
    typeof data.conversation_end !== "boolean"
  ) {
    throw new Error("Tutor returned invalid response format");
  }

  // 最後一輪必須包含 AI 產生的觀念收斂與微練習
  if (payload.stage === "followup2" || data.conversation_end === true) {
    if (
      !data.learning_summary ||
      typeof data.learning_summary.understood !== "string" ||
      typeof data.learning_summary.needs_clarification !== "string" ||
      !data.micro_practice ||
      typeof data.micro_practice.question !== "string" ||
      typeof data.micro_practice.goal !== "string" ||
      typeof data.micro_practice.hint !== "string"
    ) {
      throw new Error("Tutor returned invalid learning summary or micro practice");
    }
  }


  // 8. 整理成原本前端使用的格式
  const conversationEnd = payload.stage === "followup2"
    ? true
    : data.conversation_end;

  return {
    message: cleanAIText(data.message),
    question: conversationEnd
      ? ""
      : normalizeQuestion(cleanAIText(data.question)),
    conversation_end: conversationEnd,
    learning_summary: conversationEnd
      ? {
        understood: cleanAIText(data.learning_summary.understood),
        needs_clarification: cleanAIText(data.learning_summary.needs_clarification)
      }
      : {
        understood: "",
        needs_clarification: ""
      },
    micro_practice: conversationEnd
      ? {
        question: cleanAIText(data.micro_practice.question),
        goal: cleanAIText(data.micro_practice.goal),
        hint: cleanAIText(data.micro_practice.hint)
      }
      : {
        question: "",
        goal: "",
        hint: ""
      },
    demo_mode: false
  };
}

async function callStudyPlan(payload) {
  const { goal, subject = "" } = payload;

  if (AI_MODE === "demo") {
    return {
      tasks: [
        { id: 1, text: `整理「${goal}」的已知條件與目前卡住的地方` },
        { id: 2, text: "挑選一個最小的部分，嘗試解題或查閱課本" },
        { id: 3, text: "用自己的話整理一個重點，記下下一個問題" },
      ],
      demo_mode: true,
    };
  }

  const messages = [
    {
      role: "system",
      content: `你是一位擅長協助學生規劃短時間學習任務的 AI 助教。
請根據學生提供的科目與學習目標，規劃一份 15 分鐘學習計畫。

規則：
1. 必須拆成剛好 3 個步驟，每個步驟約 5 分鐘。
2. 步驟要具體、簡單，而且能立即執行。
3. 依照學生的目標安排，不要只給通用建議。
4. 不要加入目標以外的學習內容。
5. 只輸出 JSON，不要加入 Markdown 或其他文字。
6. 所有步驟都必須使用純文字，不得使用 Markdown 格式。
7. 數學公式使用一般文字與 Unicode 符號，不得使用 LaTeX 語法。
8. 不得輸出 HTML Entity，例如 &#x7D04;。
9. 數學符號請使用容易閱讀的形式，例如：
   - x²，不要寫成 x^2
   - √，不要寫成 \sqrt{}
   - ±，不要寫成 \pm
   - 約，不要寫成 &#x7D04;
10. 不要使用 **、$、\\( 等格式標記。

格式：
{
  "tasks": [
    { "id": 1, "text": "第一個步驟" },
    { "id": 2, "text": "第二個步驟" },
    { "id": 3, "text": "第三個步驟" }
  ]
}`,
    },
    {
      role: "user",
      content: `科目：${subject || "未指定"}\n學習目標：${goal}`,
    },
  ];

  const content = await callChatCompletion(messages, "Study Plan");

  let result;
  try {
    result = JSON.parse(content);
  } catch {
    throw new Error("Study Plan returned invalid JSON");
  }

  if (
    !result ||
    !Array.isArray(result.tasks) ||
    result.tasks.length !== 3 ||
    result.tasks.some(task =>
      !task ||
      typeof task.text !== "string" ||
      !task.text.trim()
    )
  ) {
    throw new Error("Study Plan returned invalid task structure");
  }

  return {
    tasks: result.tasks.map((task, index) => ({
      id: index + 1,
      text: task.text.trim(),
    })),
    demo_mode: false,
  };
}


async function callInsight(payload) {
  // Demo 模式不呼叫 Gemini，交由 analysis.js 使用原本的規則式結果
  if (AI_MODE === "demo") {
    return {
      insight_text: "",
      action_text: "",
      demo_mode: true,
    };
  }

  const systemPrompt = `
你是一位溫和、客觀且具有同理心的身心狀態分析助手。

你的任務是根據使用者近期的客觀紀錄、規則式分析結果與個人偏好，
產生個人化的狀態整理與具體微行動。

請遵守以下原則：
1. 使用自然、溫暖的繁體中文。
2. 必須以提供的數據與分析結果為依據，不得捏造資訊。
3. 不得自行診斷心理疾病或推測使用者的心理狀態。
4. 不得將關鍵字歸因或數據相關性描述成確定因果。
5. 若紀錄天數不足，必須說明資料有限，不得推論長期趨勢。
6. 數據欄位的意義必須正確：
   - averageMood 是心情分數，範圍 1～6。
   - averageStress 是壓力分數，範圍 1～10。
   - averageSleep 是睡眠分數，範圍 1～10，不是睡眠時數。
   - 不得將任何分數換算成小時或其他未提供的單位。
7. 當 completedDays 較少時，必須明確提醒使用者目前紀錄有限，
   這些數據只能反映目前已有的紀錄，不代表長期趨勢。
8. insight_text：整理近期身心狀態，避免單純重複數字。
9. action_text：提供 1～2 個具體、容易執行的微行動。
10. 依照使用者偏好調整陪伴方式，但不得因此改變客觀分析結果。
11. 若個人偏好資料不足，使用一般溫和且中性的表達。

請只輸出 JSON，不要加入 Markdown 或其他說明：
{
  "insight_text": "...",
  "action_text": "..."
}
`;

  const userContent = {
    analysis: payload.analysis ?? {},
    attributionText: payload.attributionText ?? "",
    profile: payload.profile ?? {},
  };

  const messages = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: JSON.stringify(userContent),
    },
  ];

  const content = await callChatCompletion(
    messages,
    "Insight"
  );

  let data;

  try {
    data = JSON.parse(content);
  } catch (error) {
    console.error("Insight JSON parse error");
    throw new Error("Insight returned invalid JSON");
  }

  if (
    typeof data.insight_text !== "string" ||
    typeof data.action_text !== "string"
  ) {
    throw new Error("Insight returned invalid response format");
  }

  return {
    insight_text: data.insight_text.trim(),
    action_text: data.action_text.trim(),
    demo_mode: false,
  };
}

module.exports = {
  callStage1,
  callStage2,
  callTutor,
  callStudyPlan,
  callChatCompletion,
  callInsight,
};
