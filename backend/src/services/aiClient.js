const AI_MODE = process.env.AI_MODE || "demo";

// 統一提問結尾。空字串保留空白，避免替已結束的對話產生問題。
function normalizeQuestion(value) {
  if (typeof value !== "string") return "";

  const question = value.trim().replace(/[？?]+\s*$/u, "").trim();
  return question ? `${question}？` : "";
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

  const response = await fetch(apiUrl, {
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

  if (!response.ok) {
    // 不把 API Key 或完整請求內容寫進錯誤訊息
    const errorText = await response.text();

    console.error(
      `${stageName} API error:`,
      response.status,
      errorText.slice(0, 500)
    );

    throw new Error(
      `${stageName} API failed: ${response.status}`
    );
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
  const conversationEnd = data.conversation_end === true;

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

  // 7. 整理成原本 conversation.js 使用的格式
  const conversationEnd = data.conversation_end === true;

  return {
    safety_escalation: data.safety_escalation === true,
    message: data.message.trim(),
    question:
      conversationEnd || data.safety_escalation === true
        ? ""
        : normalizeQuestion(data.question),
    conversation_end: conversationEnd,
    action_text:
      typeof data.action_text === "string"
        ? data.action_text.trim()
        : "",
    xai_reason:
      typeof data.xai_reason === "string"
        ? data.xai_reason.trim()
        : "",
    conversation_id: payload.conversation_id ?? null,
    demo_mode: false,
  };
}



async function callTutor(payload) {
  // 1. Demo 模式維持原本行為
  if (AI_MODE === "demo") {
    return getDemoTutor();
  }

  // 2. 根據目前教學階段，設定不同任務
  const stageInstructions = {
    start: "學生剛提出問題。先簡短回應學生的困難，再提出第一個引導問題。",
    followup: "學生已回答第一個引導問題。根據學生的回答給予回饋，再提出第二個引導問題。",
    followup2: "學生已回答第二個引導問題。整理本次學習重點，協助學生理解概念，結束本輪教學。"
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

目前階段：${payload.stage}
本階段任務：${stageInstructions[payload.stage]}
學科：${payload.subject || "未指定"}
原始問題：${payload.original_question || payload.message}
輸入方式：${payload.input_type}

請只輸出 JSON，不要加入 Markdown 或其他文字。
格式如下：
{
  "message": "對學生的回應與引導說明",
  "question": "下一個引導問題；若教學結束則為空字串",
  "conversation_end": false
}

如果目前階段是 followup2，conversation_end 必須為 true，question 必須為空字串。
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

  // 8. 整理成原本前端使用的格式
  const conversationEnd = payload.stage === "followup2"
    ? true
    : data.conversation_end;

  return {
    message: data.message.trim(),
    question: conversationEnd
      ? ""
      : normalizeQuestion(data.question),
    conversation_end: conversationEnd,
    demo_mode: false
  };
}


module.exports = {
  callStage1,
  callStage2,
  callTutor,
  callChatCompletion,
};
