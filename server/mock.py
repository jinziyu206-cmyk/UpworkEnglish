"""离线演示数据。

仅在无 Key、AI_MODE=mock、额度用尽或上游失败时使用。
键名与 schema.py 完全一致，前端两条链路共用同一套渲染逻辑。
"""


def _project(project):
    return project or {}


def evaluate(project=None, persona=None, text="", **kwargs):
    project = _project(project)
    heavy = len(text or "") > 160
    bottom = project.get("bottomLine") or "报价底线"
    return {
        "verdict": "建议有条件接单（Depends + 锁定边界）",
        "riskLevel": "中高风险 · 警惕隐性需求蔓延" if heavy else "中低风险 · 警惕隐性需求蔓延",
        "subtext": [
            "客户用 simple script / quick task 这类词描述需求，但同时要求处理格式混乱的输入，"
            "这里通常藏着 50%~70% 的数据清洗与边界调试工作量。",
            "客户强调 looking for long-term partner，常见目的是用长期合作换首单低价，"
            "不要用首单让价换未签字的未来。",
        ],
        "costRisk": "按同类交付估算真实投入 8~10 小时（含异常格式调试与联调）。"
        "若报价低于底线，实际时薪会被拖到接近本地最低工资，并带来通宵改格式的风险。",
        "advice": f"先要 3 份典型样本做准确率验证，再锁固定工期与总价；把「格式适配」「超出范围按小时计费」写进需求边界，"
        f"并守住你的约定：{bottom}。",
        "recommendedDecision": "depends",
    }


def _is_cjk(text: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fa5" for ch in str(text or ""))


def replies(project=None, persona=None, decision="depends", condition="", text="", **kwargs):
    persona = persona or {}
    role_raw = persona.get("role")
    exp_raw = persona.get("exp")
    role = "Python automation" if _is_cjk(role_raw) or not role_raw else role_raw
    exp = "5+ years delivering similar projects" if _is_cjk(exp_raw) or not exp_raw else exp_raw
    cond = condition or "let us validate 3 sample files first, then lock the timeline and fixed price"
    head = {
        "accept": "Great, let's move forward. ",
        "reject": "Thanks for the details, but this one is not a fit for me right now. ",
        "depends": "",
    }.get(decision, "")
    return {
        "chatVersion": head
        + f"Hi! I've reviewed your requirements and this sits right in my wheelhouse ({role}). "
        "Before we jump into coding, I noticed the inputs can get messy, which is where most delays come from. "
        f"How about we test 3 sample files first ({cond}) so I can give you a fixed timeline and price?",
        "emailVersion": (
            "Subject: Next steps & edge-case check for your project\n\n"
            "Hi there,\n\n"
            "Thank you for sharing the project details. Based on my experience "
            f"({exp}), the core workflow is straightforward, and I can keep the delivery predictable.\n\n"
            "To protect both your launch date and the quality bar, I recommend we align on one boundary upfront:\n"
            f"- {cond}\n\n"
            "Could you share 2-3 sample inputs and your current setup? Once reviewed, I'll send a milestone breakdown "
            "with fixed timeline and cost.\n\n"
            "Best regards,\nYour Tech Partner"
        ),
        "strategyTip": "用 Before we jump into coding 先立专家姿态，再用「要样本」把定价权拿回自己手里，"
        "客户很难在没给样本前继续压价。",
    }


def teleprompter(project=None, persona=None, goal="", **kwargs):
    goal = goal or "确认范围与工期"
    return {
        "icebreaker": [
            "Thanks for hopping on — I went through your project notes beforehand and already spotted two places "
            "where we can save you maintenance time.",
            "Before we get into technical details, let's align on your top priority for this week.",
        ],
        "agenda": [
            f"On our main goal ({goal}): I suggest splitting this into two milestones, so you see working results within 48 hours.",
            "To keep the system reliable, how should we handle unexpected or malformed inputs on your side?",
            "If anything lands outside today's scope, I'll quote it separately so your launch date doesn't slip.",
        ],
        "shield": [
            {"label": "没听清 / 信号卡顿", "en": "Sorry, the audio cut out for a second. Could you repeat that last constraint?"},
            {"label": "挡住突发加需求", "en": "That's a great idea — let's park it for Phase 2 so it doesn't delay the initial launch."},
            {"label": "争取思考时间", "en": "That's a fair point. Let me double-check the API limits on my end and confirm right after this call."},
        ],
    }


def simulate(project=None, persona=None, reply="", **kwargs):
    words = len((reply or "").split())
    if words >= 12:
        encouragement = (
            "你没有跟着对方的报价走，而是把话题拉回交付质量与边界，这一点很稳——"
            "客户会感到你是有原则的专家，而不是等在价格上让步的备选。"
        )
    else:
        encouragement = (
            "你回应得很及时，没有冷场。再补一句「数据质量决定工期」的说明，"
            "把低价方案的前提条件讲清楚，说服力会明显变强。"
        )
    return {
        "encouragement": encouragement,
        "upgradedReply": (
            "I understand budget matters, and $250 usually assumes clean, well-structured files. "
            "Your inputs are mixed-format, so roughly 60% of the work is data cleaning and edge-case handling. "
            "I can deliver a fixed scope, sample-verified, in 3 days — that protects both your launch date and my quality bar."
        ),
    }


def review(project=None, persona=None, transcript="", **kwargs):
    project = _project(project)
    old = project.get("historyNotes") or ""
    note = "已确认交付边界与验收标准，客户同意先给样本再定总价。"
    merged = old + " | " + note if old and note not in old else (old or note)
    return {
        "summary": "这轮沟通你把主动权留在了自己手里：先确认输入质量再谈价格，"
        "没有被拉着进入比价循环。隐患是工期还没有落到书面，容易被后续口头加需求稀释。",
        "newAgreements": [
            "客户先提供 3 份典型样本",
            "样本验证通过后再锁定总价与工期",
            "超出原定范围的需求单独报价",
        ],
        "scores": {"boundary": 92, "trust": 88, "price": 95},
        "updatedNotes": merged[:120],
    }


def final(project=None, persona=None, income=0, hours=1, **kwargs):
    usd = float(income or 0)
    h = float(hours or 1)
    rmb = round(usd * 7.2)
    hourly = round(usd * 7.2 / h)
    return {
        "roi": f"总营收 ${usd:.0f}（约 ¥{rmb}），实际投入 {h:g} 小时，真实时薪 ¥{hourly}/小时。"
        "前期锁定边界至少帮你避开了 2 次无偿改需求。",
        "assets": "可封装为【标准化数据清洗 + API 自动化模板】，录一段 90 秒脱敏录屏放作品集首位，"
        "下次同类单子开发时间可缩短约 60%。",
        "communication": "高光时刻：报价阶段主动提出先测样本，把客户预算从 $400 带到 $600；"
        "可升级点是把「样本验证周期」也写进里程碑，进一步压缩扯皮空间。",
        "star": "Situation: the client needed an automated parser for inconsistent documents under a tight deadline. "
        "Task: keep accuracy high without manual intervention. Action: proposed a pre-cleaning pipeline and validated "
        "edge cases with sample inputs upfront. Result: delivered a day early with zero post-launch bugs.",
        "redBlack": "✅ 优质客户特征：愿意提供测试样本、决策链路短，可以长期深耕。\n"
        "❌ 坚决避坑：在拿到样本前就承诺 100% 准确率的一口价需求。",
    }


MOCKS = {
    "evaluate": evaluate,
    "replies": replies,
    "teleprompter": teleprompter,
    "simulate": simulate,
    "review": review,
    "final": final,
}