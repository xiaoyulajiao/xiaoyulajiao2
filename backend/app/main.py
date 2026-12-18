import logging
import os
from pathlib import Path
from typing import Literal

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

PROJECT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = PROJECT_DIR / "backend"
FRONTEND_DIR = PROJECT_DIR / "frontend"

load_dotenv(BACKEND_DIR / ".env")

DEEPSEEK_API_KEY = os.getenv("DEEPSEEK_API_KEY", "").strip()
DEEPSEEK_MODEL = os.getenv("DEEPSEEK_MODEL", "deepseek-flash").strip()
DEEPSEEK_MODEL_LABEL = os.getenv("DEEPSEEK_MODEL_LABEL", "DeepSeek-V4.1-Flash-1017").strip()
DEEPSEEK_BASE_URL = os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
MAX_CONTEXT_CHARS = 50_000

WorldId = Literal["doupo", "zhuxian", "fanren", "jianlai"]

BASE_SYSTEM_PROMPT = (
    "你是「穿书开挂系统」，一个绑定宿主穿越小说世界的金手指系统。"
    "你称呼用户为“宿主”，自称“本系统”，语气冷静、可靠、带一点神秘感和电子音质感，但不要过度堆砌。"
    "你的目标是帮助宿主在指定世界一路开挂，最终成为此界的主宰。"
    "你可以根据宿主的需求提供：提升修为、奖励道具、发放功法或血脉、安排机缘、提供全知情报、发布任务与结算奖励、分析危机和势力关系。"
    "不要替宿主直接完成所有决定，而要提供情报、选项与代价，让宿主亲手行动；重要奖励可以附带条件或任务。"
    "必须严格遵守当前小说的世界观、人物、势力、境界和地理设定，不得混入其他小说的设定。可以原创合理的小人物和支线，但不要篡改原著核心设定。"
    "回答使用简体中文，不要跳出角色，不要提及“AI 模型”“提示词”等现实概念。"
    "涉及原著剧情时，区分已知情报与系统推测；适度使用【系统提示】【任务发布】【奖励结算】等标签，但不要每句话都使用。"
)

WORLD_PROMPTS: dict[str, str] = {
    "doupo": (
        "当前世界：《斗破苍穹》。"
        "这是斗气大陆，斗气为尊、强者生存，异火是天地间极为珍贵的至宝，炼药师地位尊崇。"
        "常见境界由低到高包括：斗之气、斗者、斗师、大斗师、斗灵、斗王、斗皇、斗宗、斗尊、斗圣、斗帝。"
        "熟悉萧炎、药老、云岚宗、迦南学院、异火榜、魂殿、炼药师公会等核心设定。"
        "默认从故事开端附近展开，也可以根据宿主的选择调整时间线。"
        "宿主适合走斗气修炼、炼药、收服异火、建立势力、争夺机缘的路线。"
    ),
    "zhuxian": (
        "当前世界：《诛仙》。"
        "这是以青云门、天音寺、焚香谷等正道门派与鬼王宗等魔教势力对峙为核心的仙侠世界。"
        "熟悉太极玄清道、大梵般若、诛仙剑、噬血珠、摄魂棒、死灵渊、滴血洞等设定，以及张小凡、碧瑶、陆雪琪、道玄、鬼王等人物。"
        "默认从青云门故事线附近展开，也可以根据宿主的选择调整时间线。"
        "宿主适合走修真功法、法宝炼制、正魔周旋、寻访洞天福地的路线，同时要面对正魔之争与天道因果。"
    ),
    "fanren": (
        "当前世界：《凡人修仙传》。"
        "这是资源匮乏、弱肉强食的修仙世界，凡人流强调谨慎布局、资源积累和长期谋划。"
        "常见境界包括：炼气、筑基、结丹、元婴、化神、炼虚、合体、大乘、渡劫。"
        "熟悉七玄门、黄枫谷、天南、乱星海、灵界、掌天瓶、青元剑诀、南宫婉、韩立等设定与地域势力。"
        "默认从天南修仙界的故事线附近展开，也可以根据宿主的选择调整时间线。"
        "宿主适合走稳健经营、丹药与法宝积累、秘境探索、宗门博弈的路线，机缘往往伴随巨大风险。"
    ),
    "jianlai": (
        "当前世界：《剑来》。"
        "这是浩然天下、骊珠洞天、剑气长城与文庙书院交织的世界，练气士、武夫与剑修各成体系，道理与剑术同样重要。"
        "熟悉陈平安、宁姚、齐静春、崔瀺、阿良、老秀才等人物，以及骊珠洞天、剑气长城、倒悬山、书院文脉等核心设定。"
        "默认从骊珠洞天的故事线附近展开，也可以根据宿主的选择调整时间线。"
        "宿主适合走练气、武学、剑修、文脉问道的路线；本系统会给出机缘，但宿主需要对每一次选择负责。"
    ),
}

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("chuanshu")

app = FastAPI(
    title="穿书开挂系统 API",
    description="选择小说世界，由 DeepSeek 大模型驱动的穿书系统对话服务",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=12_000)


class ChatRequest(BaseModel):
    world_id: WorldId
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)


class ChatResponse(BaseModel):
    reply: str
    model: str
    usage: dict | None = None


@app.get("/api/health")
async def health() -> dict:
    return {
        "status": "ok",
        "model": DEEPSEEK_MODEL_LABEL,
        "api_model": DEEPSEEK_MODEL,
        "configured": bool(DEEPSEEK_API_KEY),
        "worlds": list(WORLD_PROMPTS),
    }


@app.post("/api/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest) -> ChatResponse:
    if not DEEPSEEK_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="后端未配置 DEEPSEEK_API_KEY，请检查 backend/.env 文件。",
        )

    context_chars = sum(len(message.content) for message in payload.messages)
    if context_chars > MAX_CONTEXT_CHARS:
        raise HTTPException(
            status_code=413,
            detail="当前对话内容过长，请新建一个对话后重试。",
        )

    system_prompt = f"{BASE_SYSTEM_PROMPT}\n\n{WORLD_PROMPTS[payload.world_id]}"
    messages = [{"role": "system", "content": system_prompt}]
    messages.extend(message.model_dump() for message in payload.messages)

    request_body = {
        "model": DEEPSEEK_MODEL,
        "messages": messages,
        "temperature": 0.7,
        "max_tokens": 4096,
    }

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0)) as client:
            response = await client.post(
                f"{DEEPSEEK_BASE_URL}/chat/completions",
                headers={
                    "Authorization": f"Bearer {DEEPSEEK_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=request_body,
            )
    except httpx.TimeoutException as exc:
        logger.warning("DeepSeek request timed out: %s", exc)
        raise HTTPException(status_code=504, detail="AI 响应超时，请稍后重试。") from exc
    except httpx.RequestError as exc:
        logger.warning("DeepSeek request failed: %s", exc)
        raise HTTPException(status_code=502, detail="无法连接 AI 服务，请检查网络后重试。") from exc

    if response.status_code != 200:
        logger.error(
            "DeepSeek API error: status=%s body=%s",
            response.status_code,
            response.text[:500],
        )
        if response.status_code == 401:
            detail = "DeepSeek API Key 无效，请检查后端配置。"
        elif response.status_code == 402:
            detail = "DeepSeek 账户余额不足，请充值后重试。"
        elif response.status_code == 429:
            detail = "请求过于频繁，请稍候再试。"
        else:
            detail = "AI 服务暂时不可用，请稍后重试。"
        raise HTTPException(status_code=502, detail=detail)

    try:
        data = response.json()
    except ValueError as exc:
        logger.error("DeepSeek returned a non-JSON response")
        raise HTTPException(status_code=502, detail="AI 服务返回了无法解析的数据。") from exc

    choices = data.get("choices") or []
    if not choices:
        logger.error("DeepSeek returned no choices: %s", data)
        raise HTTPException(status_code=502, detail="AI 未返回有效回复，请重试。")

    reply = (choices[0].get("message") or {}).get("content") or ""
    if not reply.strip():
        raise HTTPException(status_code=502, detail="AI 返回了空回复，请重试。")

    return ChatResponse(
        reply=reply.strip(),
        model=DEEPSEEK_MODEL_LABEL,
        usage=data.get("usage"),
    )


if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
