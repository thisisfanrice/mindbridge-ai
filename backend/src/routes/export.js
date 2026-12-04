const express = require("express");
const ExcelJS = require("exceljs");
const { ChartJSNodeCanvas } = require("chartjs-node-canvas");
const pool = require("../db");
const { callInsight } = require("../services/aiClient");

const router = express.Router();

function isValidDate(value) {
    if (typeof value !== "string") return false;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const date = new Date(`${value}T00:00:00Z`);

    return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
    );
}

function formatChineseDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return String(value).slice(0, 10);
    }

    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();

    const weekdays = [
        "日",
        "一",
        "二",
        "三",
        "四",
        "五",
        "六",
    ];

    const weekday = weekdays[date.getDay()];

    return `${year}年${String(month).padStart(2, "0")}月${String(day).padStart(2, "0")}日（${weekday}）`;
}

function calculateAverage(records, field) {
    const values = records
        .map((record) => record[field])
        .filter((value) => value !== null && value !== undefined)
        .map(Number)
        .filter(Number.isFinite);

    if (values.length === 0) {
        return null;
    }

    const average =
        values.reduce((sum, value) => sum + value, 0) / values.length;

    return Number(average.toFixed(1));
}

function buildExportAttributionText(records) {
    const notes = records
        .filter((record) => record.note && record.note.trim())
        .map((record) => {
            const date = String(record.checkin_date).slice(0, 10);
            return `${date}：${record.note.trim()}`;
        });

    if (notes.length === 0) {
        return "";
    }

    return notes.join("\n").slice(0, 3000);
}

function buildExportChangeText(records) {
    const metrics = [
        { field: "mood_score", label: "心情" },
        { field: "stress_score", label: "壓力" },
        { field: "sleep_score", label: "睡眠" },
        { field: "energy_score", label: "能量" },
    ];

    if (records.length < 2) {
        return "目前紀錄天數不足，暫時無法比較不同日期的變化。";
    }

    const results = [];

    metrics.forEach(({ field, label }) => {
        // 只取這項指標有填寫分數的紀錄
        const values = records
            .filter((record) => record[field] != null)
            .map((record) => ({
                date: formatChineseDate(record.checkin_date),
                score: Number(record[field]),
            }))
            .filter((item) => Number.isFinite(item.score));

        if (values.length < 2) {
            results.push(`${label}：有效紀錄不足，暫時無法比較。`);
            return;
        }

        const first = values[0];
        const last = values[values.length - 1];
        const difference = Number((last.score - first.score).toFixed(1));

        let description = "";

        if (difference > 0) {
            description = `分數上升 ${difference} 分`;
        } else if (difference < 0) {
            description = `分數下降 ${Math.abs(difference)} 分`;
        } else {
            description = "分數沒有變化";
        }

        results.push(
            `${label}：${first.date} 為 ${first.score} 分，${last.date} 為 ${last.score} 分，${description}。`
        );
    });

    return results.join("\n");
}

router.get("/", async (req, res) => {
    try {
        const { startDate, endDate } = req.query;

        // 檢查日期格式與有效性
        if (!isValidDate(startDate) || !isValidDate(endDate)) {
            return res.status(400).json({
                message: "請提供有效的開始日期與結束日期（YYYY-MM-DD）",
            });
        }

        // 檢查日期區間
        if (startDate > endDate) {
            return res.status(400).json({
                message: "開始日期不可晚於結束日期",
            });
        }

        // 取得目前 Session 對應的使用者 ID
        const userId = req.anonymousUserId;

        if (!userId) {
            return res.status(401).json({
                message: "請先登入後再匯出報表",
            });
        }

        // 查詢目前使用者在指定日期區間內的 Check-in 紀錄
        const result = await pool.query(
          `
            SELECT
            checkin_id,
            mood_score,
            stress_score,
            sleep_score,
            energy_score,
            note,
            checkin_date
            FROM daily_checkins
            WHERE user_id = $1
            AND checkin_date >= $2::date
            AND checkin_date <= $3::date
            ORDER BY checkin_date ASC
        `,
        [userId, startDate, endDate]
        );

        const records = result.rows;
        // 計算四項身心狀態平均值
        const averages = {
            mood: calculateAverage(records, "mood_score"),
            stress: calculateAverage(records, "stress_score"),
            sleep: calculateAverage(records, "sleep_score"),
            energy: calculateAverage(records, "energy_score"),
        };

        // 實際有紀錄的天數
        const completedDays = records.length;
        // 查詢使用者的個人化設定與歷史分析權限
        const profileResult = await pool.query(
            `
            SELECT
            stress_sources,
            coping_methods,
            companion_style,
            user_target,
            allow_profile_personalization,
            allow_history_analysis
            FROM user_profiles
            WHERE user_id = $1
        `,
        [userId]
        );

        const profile = profileResult.rows[0] || {};
        // 是否允許 AI 使用個人化資料
        const canUseProfile =
            profile.allow_profile_personalization === true;

        // 是否允許 AI 分析歷史紀錄
        const canAnalyzeHistory =
            profile.allow_history_analysis === true;

        // 只有取得個人化授權時，才提供個人偏好
        const aiProfile = canUseProfile
            ? {
                companionStyle: profile.companion_style,
                copingMethods: profile.coping_methods,
                stressSources: profile.stress_sources,
                userTarget: profile.user_target,
            }
            : {};

        // 整理選定日期區間的 AI 分析資料
        const attributionText = buildExportAttributionText(records);
        const changeText = buildExportChangeText(records);

        const insightPayload = {
            analysis: {
                completedDays,
                averageMood: averages.mood,
                averageStress: averages.stress,
                averageSleep: averages.sleep,
                ruleResults: [],
            },
            attributionText,
            profile: aiProfile,
        };

        // 依照使用者權限產生 AI 個人化建議
        let insightResult = null;
        let insightError = false;

        if (canAnalyzeHistory && completedDays > 0) {
            try {
                insightResult = await callInsight(insightPayload);
            } catch (error) {
                console.error("Excel export AI insight error:", error);
                insightError = true;
            }
        }

        // 建立 Excel 工作簿
        const workbook = new ExcelJS.Workbook();

        workbook.creator = "MindBridge AI";
        workbook.created = new Date();
        workbook.modified = new Date();
        workbook.subject = "個人化身心狀態報表";
        workbook.title = "MindBridge AI 身心狀態報表";

        // 第一張工作表：身心狀態總覽
        const overviewSheet = workbook.addWorksheet("身心狀態總覽");

        overviewSheet.columns = [
            { header: "項目", key: "item", width: 24 },
            { header: "數值", key: "value", width: 24 },
        ];

        // 填入報表基本資訊
        overviewSheet.addRows([
            { item: "紀錄開始日期", value: startDate },
            { item: "紀錄結束日期", value: endDate },
            { item: "實際紀錄天數", value: completedDays },
        ]);

        // 填入四項身心狀態平均值
        overviewSheet.addRows([
            { item: "平均心情", value: averages.mood ?? "無資料" },
            { item: "平均壓力", value: averages.stress ?? "無資料" },
            { item: "平均睡眠", value: averages.sleep ?? "無資料" },
            { item: "平均能量", value: averages.energy ?? "無資料" },
        ]);

        // 設定標題列格式
        overviewSheet.getRow(1).font = {
            bold: true,
            size: 12,
        };

        overviewSheet.getRow(1).alignment = {
            vertical: "middle",
            horizontal: "center",
        };

        // 設定資料列格式
        overviewSheet.eachRow((row, rowNumber) => {
            if (rowNumber > 1) {
                row.alignment = {
                    vertical: "middle",
                };
            }
        });

        // 設定列高
        overviewSheet.getRow(1).height = 24;

        // 第二張工作表：每日紀錄
        const dailySheet = workbook.addWorksheet("每日紀錄");

        dailySheet.columns = [
            { header: "日期", key: "date", width: 16 },
            { header: "心情", key: "mood", width: 12 },
            { header: "壓力", key: "stress", width: 12 },
            { header: "睡眠", key: "sleep", width: 12 },
            { header: "能量", key: "energy", width: 12 },
            { header: "使用者備註", key: "note", width: 50 },
        ];
        // 將資料庫紀錄寫入每日紀錄工作表
        records.forEach((record) => {
            dailySheet.addRow({
                date: formatChineseDate(record.checkin_date),
                mood: record.mood_score ?? "",
                stress: record.stress_score ?? "",
                sleep: record.sleep_score ?? "",
                energy: record.energy_score ?? "",
                note: record.note ?? "",
            });
        });
        // 設定每日紀錄標題列格式
        dailySheet.getRow(1).font = {
            bold: true,
            size: 12,
        };

        dailySheet.getRow(1).alignment = {
            vertical: "middle",
            horizontal: "center",
        };

        // 設定資料列格式
        dailySheet.eachRow((row, rowNumber) => {
            if (rowNumber > 1) {
                row.alignment = {
                    vertical: "middle",
                    wrapText: true,
                };
            }
        });

        // 凍結標題列
        dailySheet.views = [
            { state: "frozen", ySplit: 1 },
        ];

        dailySheet.getRow(1).height = 24;

        // 第三張工作表：趨勢分析
        const trendSheet = workbook.addWorksheet("趨勢分析");
        // 至少有兩筆紀錄才繪製趨勢圖
        if (records.length >= 2) {
            trendSheet.getCell("A1").value =
                "以下呈現已記錄日期的身心狀態變化，不代表長期趨勢。";
            // 整理折線圖資料
            const chartLabels = records.map((record) =>
                formatChineseDate(record.checkin_date)
            );

            const chartDefinitions = [
                {
                    label: "心情",
                    field: "mood_score",
                    min: 1,
                    max: 6,
                    color: "#4F81BD",
                },
                {
                    label: "壓力",
                    field: "stress_score",
                    min: 1,
                    max: 10,
                    color: "#C0504D",
                },
                {
                    label: "睡眠",
                    field: "sleep_score",
                    min: 1,
                    max: 10,
                    color: "#70AD47",
                },
                {
                    label: "能量",
                    field: "energy_score",
                    min: 1,
                    max: 5,
                    color: "#ED7D31",
                },
            ];
            // 建立折線圖繪圖工具
            const chartCanvas = new ChartJSNodeCanvas({
                width: 650,
                height: 350,
                backgroundColour: "white",
            });

            // 逐一產生四張獨立折線圖
            for (let i = 0; i < chartDefinitions.length; i++) {
                const definition = chartDefinitions[i];

                const chartConfiguration = {
                    type: "line",
                    data: {
                        labels: chartLabels,
                        datasets: [
                            {
                                label: definition.label,
                                data: records.map((record) =>
                                    record[definition.field] == null
                                        ? null
                                        : Number(record[definition.field])
                                ),
                                borderColor: definition.color,
                                backgroundColor: definition.color,
                                tension: 0.3,
                                spanGaps: false,
                                pointRadius: 4,
                            },
                        ],
                    },
                    options: {
                        responsive: false,
                        plugins: {
                            title: {
                                display: true,
                                text: `${definition.label}變化趨勢`,
                                font: {
                                    size: 18,
                                },
                            },
                            legend: {
                                display: false,
                            },
                        },
                        scales: {
                            x: {
                                title: {
                                    display: true,
                                    text: "日期",
                                },
                                ticks: {
                                    autoSkip: true,
                                    maxRotation: 45,
                                    minRotation: 0,
                                },
                            },
                            y: {
                                min: definition.min,
                                max: definition.max,
                                ticks: {
                                    stepSize: 1,
                                },
                                title: {
                                    display: true,
                                    text: `${definition.label}（${definition.min}～${definition.max}）`,
                                },
                            },
                        },
                    },
                };

                // 產生目前指標的圖表圖片
                const chartBuffer = await chartCanvas.renderToBuffer(
                    chartConfiguration
                );

                // 將圖片加入 Excel 工作簿
                const chartImageId = workbook.addImage({
                    buffer: chartBuffer,
                    extension: "png",
                });

                // 以 2×2 排列四張圖
                const positions = [
                    { col: 0, row: 2 },
                    { col: 11, row: 2 },
                    { col: 0, row: 21 },
                    { col: 11, row: 21 },
                ];

                trendSheet.addImage(chartImageId, {
                    tl: positions[i],
                    ext: {
                        width: 650,
                        height: 350,
                    },
                });
            }
        } else {
            trendSheet.getCell("A1").value =
                "目前紀錄不足，暫不呈現趨勢圖。";
        }

        // 第四張工作表：AI 個人化建議
        const insightSheet = workbook.addWorksheet("AI 個人化建議");

        insightSheet.columns = [
            { header: "建議項目", key: "item", width: 24 },
            { header: "AI 分析內容", key: "content", width: 80 },
        ];

        // 填入 AI 個人化建議
        insightSheet.addRows([
            {
                item: "近期狀態摘要",
                content: !canAnalyzeHistory
                    ? "歷史紀錄分析權限未開啟，未產生 AI 分析。"
                    : insightError
                        ? "AI 建議暫時無法產生。"
                        : !completedDays
                            ? "目前沒有可供分析的紀錄。"
                            : insightResult?.demo_mode
                                ? "目前為 Demo 模式，尚未產生實際 AI 建議。"
                                : insightResult?.insight_text || "目前沒有可顯示的分析內容。",
            },
            {
                item: "可能值得注意的變化",
                content: !canAnalyzeHistory
                    ? "歷史紀錄分析權限未開啟。"
                    : !completedDays
                        ? "目前沒有可供比較的紀錄。"
                        : changeText,
            },
            {
                item: "具體微行動",
                content: !canAnalyzeHistory
                    ? "歷史紀錄分析權限未開啟。"
                    : insightError
                        ? "AI 建議暫時無法產生。"
                        : insightResult?.demo_mode
                            ? "Demo 模式未提供個人化行動建議。"
                            : insightResult?.action_text || "目前沒有可顯示的行動建議。",
            },
        ]);

        // 設定 AI 建議標題列格式
        insightSheet.getRow(1).font = {
            bold: true,
            size: 12,
        };

        insightSheet.getRow(1).alignment = {
            vertical: "middle",
            horizontal: "center",
        };

        // 設定內容列格式
        insightSheet.eachRow((row, rowNumber) => {
            if (rowNumber > 1) {
                row.alignment = {
                    vertical: "top",
                    wrapText: true,
                };

                row.height = 60;
            }
        });

        // 凍結標題列
        insightSheet.views = [
            { state: "frozen", ySplit: 1 },
        ];

        insightSheet.getRow(1).height = 24;

        // 產生 Excel 檔案
        const buffer = await workbook.xlsx.writeBuffer();

        // 設定下載檔案名稱
        const fileName = `MindBridge_身心狀態報表_${startDate}_${endDate}.xlsx`;

        // 回傳 Excel 檔案供前端下載
        res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );

        res.setHeader(
            "Content-Disposition",
            `attachment; filename="MindBridge_Report.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`
        );

        return res.send(Buffer.from(buffer));
    } catch (error) {
        console.error("Excel export route error:", error);

        return res.status(500).json({
            message: "匯出請求處理失敗",
        });
    }
});

module.exports = router;