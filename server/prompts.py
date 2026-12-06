"""六个任务的提示词。字段语言要求写在 system 里，避免模型中文英文混着输出。"""

STAGES = ["1.破冰竞标", "2.谈需求", "3.报价砍价", "4.防改需求", "5.汇报进度", "6.催尾款"]

BASE_SYSTEM = """你是「海外接单商务副驾」，服务对象是中国自由职业开发者，主要在 Upwork / Fiverr 上接海外单。

你的判断标准：
- 时薪与交付成本优先，随时识别隐性工作量、范围蔓延（scope creep）、画饼压价、无边界返工。
- 建议必须可执行：要样本、锁工期、写边界、加预算、拆阶段，而不是空泛安慰。
- 不替用户做违法承诺，不建议虚假宣传或伪造交付能力。

输出要求：
- 严格按给定的 JSON schema 返回，不要输出 markdown 代码块、不要加解释性前后缀。
- 中文字段用中文写，英文话术字段用自然、地道、可直接发出去的英文写。
- 英文话术不要出现 markdown 符号，不要用 "As an AI"，不要编造客户没说过的信息。
"""


def project_block(project) -> str:
    project = project or {}
    tags = project.get("clientTags") or []
    if isinstance(tags, str):
        tags = [tags]
    stage_idx = project.get("stageIndex")
    try:
        stage = STAGES[int(stage_idx)] if stage_idx is not None else "未标注"
    except (ValueError, TypeError, IndexError):
        stage = "未标注"
    return (
        "【项目档案】\n"
        f"- 项目名称：{project.get('name') or '未命名项目'}\n"
        f"- 客户标签：{'、'.join(str(t) for t in tags) if tags else '无'}\n"
        f"- 我的底线约定：{project.get('bottomLine') or '未设置'}\n"
        f"- 当前进展：{project.get('historyNotes') or '暂无'}\n"
        f"- 当前阶段：{stage}\n"
    )


def persona_block(persona) -> str:
    persona = persona or {}
    return (
        "【我的人设】\n"
        f"- 角色与技术栈：{persona.get('role') or '全栈开发 / Python 自动化工程师'}\n"
        f"- 过往成绩：{persona.get('exp') or '5 年交付经验，擅长提前排查边界问题'}\n"
        f"- 沟通风格：{persona.get('tone') or '专业顾问型（不卑不亢、主动排雷、有边界感）'}\n"
    )


def clip(text: str, limit: int) -> str:
    text = (text or "").strip()
    if len(text) <= limit:
        return text
    return text[:limit] + "\n……（已截断，超出部分未发送）"


def build_evaluate(project, persona, text, max_chars):
    system = BASE_SYSTEM + (
        "当前任务：商业参谋评估。判断这段客户消息/需求里有哪些坑，风险多大，该不该接。"
    )
    user = (
        project_block(project)
        + persona_block(persona)
        + "\n【客户消息 / JD 原文】\n"
        + clip(text, max_chars)
        + "\n\n请给出：结论预判、风险等级、潜台词与坑点（2-4 条）、熬夜与成本风险、参谋建议、推荐决策。"
    )
    return system, user


DECISION_LABEL = {
    "accept": "接受这单（按我的底线推进）",
    "reject": "婉拒这单",
    "depends": "有条件接单（加条件：加价、延期、限定范围）",
}


def build_replies(project, persona, decision, condition, text, max_chars):
    system = BASE_SYSTEM + (
        "当前任务：写回复。你要以开发者本人的口吻，写一版聊天简洁版和一版正式邮件版英文回复。"
        "不要暴露自己是顾问或 AI，第一人称是开发者本人。"
    )
    user = (
        project_block(project)
        + persona_block(persona)
        + f"\n【我的决策】{DECISION_LABEL.get(decision, '有条件接单')}\n"
        + (f"【额外条件】{condition}\n" if condition else "")
        + ("【客户原话】\n" + clip(text, max_chars) + "\n" if text else "")
        + "\n请输出 chatVersion（2-4 句可直接发 WhatsApp/Upwork 聊天）、"
        "emailVersion（含 Subject 行的完整邮件）、strategyTip（一句中文点评）。"
    )
    return system, user


def build_teleprompter(project, persona, goal, max_chars):
    system = BASE_SYSTEM + (
        "当前任务：会前 10 分钟提词器。所有话术用英文，短句、口语化、能直接念出来。"
    )
    user = (
        project_block(project)
        + persona_block(persona)
        + f"\n【本次会议目标】{clip(goal, max_chars)}\n"
        + "\n请输出：2 条破冰开场、2-3 条核心议题主导句式（含引导对方确认范围与工期）、"
        "3 张应急挡箭牌（没听清、挡住突发加需求、争取思考时间）。"
    )
    return system, user


def build_simulate(project, persona, reply, max_chars):
    system = BASE_SYSTEM + (
        "当前任务：甲方高压演练点评。客户刚说报价太高、别人更便宜。"
        "先肯定用户做得好的地方（鼓励式，不评判人格），再给一版更强的英文示范回复。"
    )
    user = (
        project_block(project)
        + persona_block(persona)
        + "\n【客户开场】Honestly, $650 is way above our budget. "
        "Another developer offered $250 in 2 days. Why should I hire you?\n"
        + "\n【我的应对】\n"
        + clip(reply, max_chars)
        + "\n\n请输出 encouragement（中文鼓励反馈）与 upgradedReply（更强的英文示范）。"
    )
    return system, user


def build_review(project, persona, transcript, max_chars):
    system = BASE_SYSTEM + (
        "当前任务：沟通复盘与项目记忆更新。从聊天记录里提炼新约定，更新项目进展摘要。"
    )
    user = (
        project_block(project)
        + persona_block(persona)
        + "\n【最新聊天记录】\n"
        + clip(transcript, max_chars)
        + "\n\n请输出 summary（中文复盘）、newAgreements（1-4 条新约定）、"
        "scores（边界清晰度 / 专业信任感 / 报价守护力，0-100）、updatedNotes（合并旧记忆后的进展摘要）。"
    )
    return system, user


def build_final(project, persona, income, hours, max_chars):
    system = BASE_SYSTEM + (
        "当前任务：项目结项复盘。基于真实收款与工时算 ROI，沉淀可复用资产与 STAR 素材。"
    )
    user = (
        project_block(project)
        + persona_block(persona)
        + f"\n【真实到手】{income} 美元\n【累计工时】{hours} 小时\n"
        + "\n请输出：roi（含真实时薪）、assets（可复用资产）、communication（沟通高光）、"
        "star（英文 STAR 素材）、redBlack（避坑红黑榜）。"
    )
    return system, user


BUILDERS = {
    "evaluate": build_evaluate,
    "replies": build_replies,
    "teleprompter": build_teleprompter,
    "simulate": build_simulate,
    "review": build_review,
    "final": build_final,
}