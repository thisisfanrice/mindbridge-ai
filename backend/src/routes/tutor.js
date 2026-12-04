const express = require("express");
const router = express.Router();
const { callTutor, callStudyPlan } = require("../services/aiClient");

function normalizeText(value, maxLength = 4000) {
    if (typeof value !== "string") return "";
    return value.trim().slice(0, maxLength);
}

router.post("/", async (req, res) => {
    try {
        const {
            message,
            input_type = "text",
            stage = "start",
            subject = "",
            original_question = "",
            tutor_question = "",
            tutor_history = [],
            tutor_round = 0,
        } = req.body;

        const normalizedMessage = normalizeText(message);
        if (
            !Array.isArray(tutor_history) ||
            tutor_history.length > 20 ||
            !tutor_history.every(
                (item) =>
                    item &&
                    ["user", "assistant"].includes(item.role) &&
                    typeof item.content === "string" &&
                    item.content.length <= 4000
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid tutor history",
            });
        }

        if (!normalizedMessage) {
            return res.status(400).json({
                success: false,
                message: "message is required",
            });
        }

        if (!["text", "voice"].includes(input_type)) {
            return res.status(400).json({
                success: false,
                message: "input_type must be text or voice",
            });
        }

        if (!["start", "followup", "followup2"].includes(stage)) {
            return res.status(400).json({
                success: false,
                message: "stage must be start, followup, or followup2",
            });
        }

        // 最多讓學生回答4次
        if (
            !Number.isInteger(tutor_round) ||
            tutor_round < 0 ||
            tutor_round > 4
        ) {
            return res.status(400).json({
                success: false,
                message: "tutor_round must be an integer between 0 and 4",
            });
        }

        const payload = {
            message: normalizedMessage,
            input_type,
            stage,
            subject: normalizeText(subject, 80),
            original_question: normalizeText(original_question),
            tutor_question: normalizeText(tutor_question),
            tutor_history,
            tutor_round,
        };

        let tutorResponse = await callTutor(payload);

        /*
         * 錄影 Demo 固定為三輪：
         * start -> 第一個引導問題
         * followup -> 第二個引導問題
         * followup2 -> 收斂
         * External 模式仍由外部 Tutor API 決定流程。
         */
        if (tutorResponse.demo_mode === true) {
            if (stage === "start") {
                tutorResponse = {
                    message:
                        "三角函數剛開始最容易卡在斜邊、對邊、鄰邊的判斷。先不要一次背全部，我們先只找最容易辨認的一條。",
                    question:
                        "在直角三角形裡，最長而且正對直角的那一邊叫什麼？",
                    conversation_end: false,
                    demo_mode: true,
                };
            } else if (stage === "followup") {
                tutorResponse = {
                    message:
                        "先找到斜邊之後，剩下兩條邊就可以依照題目指定的角來分。",
                    question:
                        "如果題目指定一個角，正對這個角的邊叫什麼？貼著這個角、但不是斜邊的又叫什麼？",
                    conversation_end: false,
                    demo_mode: true,
                };
            } else if (stage === "followup2") {
                tutorResponse = {
                    message:
                        "可以把判斷順序整理成三步：先找斜邊，再依指定角分出對邊和鄰邊，最後才套 sin＝對邊／斜邊、cos＝鄰邊／斜邊。這樣比較不容易把兩個公式混在一起。",
                    question: "",
                    conversation_end: true,
                    demo_mode: true,
                };
            }
        }


        return res.status(200).json({
            success: true,
            message:
                typeof tutorResponse.message === "string"
                    ? tutorResponse.message
                    : "",
            question:
                tutorResponse.conversation_end === true
                    ? ""
                    : typeof tutorResponse.question === "string"
                        ? tutorResponse.question
                        : "",
            conversation_end:
                tutorResponse.conversation_end === true,

            learning_summary: {
                understood:
                    typeof tutorResponse.learning_summary?.understood === "string"
                        ? tutorResponse.learning_summary.understood
                        : "",
                needs_clarification:
                    typeof tutorResponse.learning_summary?.needs_clarification === "string"
                        ? tutorResponse.learning_summary.needs_clarification
                        : "",
            },

            micro_practice: {
                question:
                    typeof tutorResponse.micro_practice?.question === "string"
                        ? tutorResponse.micro_practice.question
                        : "",
                goal:
                    typeof tutorResponse.micro_practice?.goal === "string"
                        ? tutorResponse.micro_practice.goal
                        : "",
                hint:
                    typeof tutorResponse.micro_practice?.hint === "string"
                        ? tutorResponse.micro_practice.hint
                        : "",
            },

            demo_mode:
                tutorResponse.demo_mode === true,
            posture_state: "tutoring",
        });
    } catch (error) {
        const apiStatusMatch =
            typeof error?.message === "string"
                ? error.message.match(/API failed: (\d{3})/)
                : null;

        const apiStatus = apiStatusMatch
            ? Number(apiStatusMatch[1])
            : null;

        const isTemporaryError =
            [429, 502, 503, 504].includes(apiStatus);

        console.error(
            "Tutor error:",
            apiStatus
                ? `AI API ${apiStatus}`
                : error?.message || "internal"
        );

        return res.status(
            isTemporaryError ? 503 : 500
        ).json({
            success: false,
            message: isTemporaryError
                ? "AI service is temporarily unavailable. Please try again later."
                : "Unable to process tutor request",
        });
    }
});

router.post("/plan", async (req, res) => {
    try {
        const goal = normalizeText(req.body.goal, 500);
        const subject = normalizeText(req.body.subject, 100);

        if (!goal) {
            return res.status(400).json({
                success: false,
                message: "請先輸入學習目標。",
            });
        }

        const result = await callStudyPlan({ goal, subject });

        return res.json({
            success: true,
            tasks: result.tasks,
            demo_mode: result.demo_mode,
        });
    } catch (error) {
        console.error("Study Plan error:", error.message);

        return res.status(500).json({
            success: false,
            message: "目前無法產生學習計畫，請稍後再試。",
        });
    }
});

module.exports = router;
