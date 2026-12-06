"""六个任务的出参契约。

前端按同一份键名渲染，另加兜底；服务端用 pydantic 约束模型输出，
两层防护后页面不会出现 undefined。
"""

from typing import Literal, List

from pydantic import BaseModel, Field


class EvaluateOut(BaseModel):
    verdict: str = Field(description="一句话结论预判，中文，例如：建议有条件接单（Depends + 锁定边界）")
    riskLevel: str = Field(description="风险等级标签，中文短语，例如：中高风险 · 隐性需求蔓延")
    subtext: List[str] = Field(description="2-4 条潜台词与坑点，每条一句中文，点明客户话术背后的真实意图")
    costRisk: str = Field(description="熬夜与成本风险，中文 1-2 句，包含预估工时或返工风险")
    advice: str = Field(description="参谋建议，中文 1-2 句，必须可执行（要样本、锁工期、加价、写边界等）")
    recommendedDecision: Literal["accept", "reject", "depends"] = Field(
        description="推荐决策：accept 接受 / reject 婉拒 / depends 有条件接单"
    )


class RepliesOut(BaseModel):
    chatVersion: str = Field(description="聊天工具可直发的英文简洁版，2-4 句，不用 markdown、不用换行标题")
    emailVersion: str = Field(
        description="英文邮件正式版，含 Subject 行、称呼、要点、结尾，段落之间用 \\n\\n 分隔"
    )
    strategyTip: str = Field(description="一句中文话术心机点评，说明这版回复为什么有效")


class ShieldCard(BaseModel):
    label: str = Field(description="中文场景标签，例如：没听清 / 挡住突发加需求")
    en: str = Field(description="对应的一句英文应急话术")


class TeleprompterOut(BaseModel):
    icebreaker: List[str] = Field(description="2 条英文破冰开场，立住专家人设")
    agenda: List[str] = Field(description="2-3 条英文核心议题主导句式，包含引导对方确认范围边界")
    shield: List[ShieldCard] = Field(description="3 张英文应急挡箭牌")


class SimulateOut(BaseModel):
    encouragement: str = Field(description="中文鼓励式反馈，先肯定做得好的地方，2-3 句")
    upgradedReply: str = Field(description="一段更强的英文示范回复，守住报价与边界")


class ReviewScores(BaseModel):
    boundary: int = Field(description="边界清晰度评分，0-100 整数")
    trust: int = Field(description="专业信任感评分，0-100 整数")
    price: int = Field(description="报价守护力评分，0-100 整数")


class ReviewOut(BaseModel):
    summary: str = Field(description="这段沟通的中文复盘，2-3 句，指出表现与隐患")
    newAgreements: List[str] = Field(description="1-4 条这次沟通新达成的约定，中文短句")
    scores: ReviewScores = Field(description="三项评分")
    updatedNotes: str = Field(description="合并旧记忆后的项目进展摘要，中文一句话，不超过 120 字")


class FinalOut(BaseModel):
    roi: str = Field(description="商业分析与真实时薪 ROI，中文 2-3 句，含金额与小时数")
    assets: str = Field(description="可复用经验与微产品转化建议，中文 1-2 句")
    communication: str = Field(description="沟通表现高光与升级建议，中文 1-2 句")
    star: str = Field(description="英文 STAR 面试素材，四段一句到底，Situation/Task/Action/Result 齐全")
    redBlack: str = Field(description="避坑红黑榜，用 ✅ 和 ❌ 各起一条，中文")


TASK_MODELS = {
    "evaluate": EvaluateOut,
    "replies": RepliesOut,
    "teleprompter": TeleprompterOut,
    "simulate": SimulateOut,
    "review": ReviewOut,
    "final": FinalOut,
}