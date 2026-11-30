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

  const data = await callExternalAPI(
    process.env.AI_STAGE1_URL,
    payload,
    "Stage 1"
  );

  return {
    safety_escalation: data.safety_escalation === true,
    summary_state: typeof data.summary_state === "string" ? data.summary_state : "",
    message: typeof data.message === "string" ? data.message : "",
    question: data.conversation_end === true || data.safety_escalation === true
      ? ""
      : normalizeQuestion(data.question),
    conversation_end: data.conversation_end === true,
    xai_reason: typeof data.xai_reason === "string" ? data.xai_reason : "",
    demo_mode: false,
  };
}

async function callStage2(payload) {
  if (AI_MODE === "demo") {
    return getDemoStage2(payload);
  }

  const data = await callExternalAPI(
    process.env.AI_STAGE2_URL,
    payload,
    "Stage 2"
  );

  return {
    safety_escalation: data.safety_escalation === true,
    message: typeof data.message === "string" ? data.message : "",
    question: data.conversation_end === true || data.safety_escalation === true
      ? ""
      : normalizeQuestion(data.question),
    conversation_end: data.conversation_end === true,
    action_text:
      typeof data.action_text === "string" ? data.action_text.trim() : "",
    xai_reason: typeof data.xai_reason === "string" ? data.xai_reason : "",
    conversation_id: typeof data.conversation_id === "string" ? data.conversation_id : null,
    demo_mode: false,
  };
}

async function callTutor(payload) {
  if (AI_MODE === "demo") {
    return getDemoTutor();
  }

  const data = await callExternalAPI(
    process.env.AI_TUTOR_URL,
    payload,
    "Tutor"
  );

  return {
    message: typeof data.message === "string" ? data.message : "",
    question: data.conversation_end === true
      ? ""
      : normalizeQuestion(data.question),
    conversation_end: data.conversation_end === true,
    demo_mode: false,
  };
}

module.exports = {
  callStage1,
  callStage2,
  callTutor,
  callChatCompletion,
};
