import type {
  DeslopDiff,
  GateWarning,
  SSEEventMessage,
  StylePresetId,
} from '@/types/studio'

export interface MockStreamController {
  confirmOutline: (editedOutline: string) => void
  cancel: () => void
}

interface MockDraftParagraph {
  text: string
  /** 本段流式写完后立即异步推送的旁路门禁（绝不阻塞下一段写入） */
  gateWarning?: Omit<GateWarning, 'status'>
  /** 本段流式写完后立即异步推送的旁路去 AI 味建议 */
  deslopDiff?: Omit<DeslopDiff, 'status'>
}

const OUTLINE_TEMPLATES: Record<StylePresetId, string> = {
  fierce_action: `【第42章细纲 · 凌厉热血】
1. 绝境止血（承接第41章末）：林玄躲入钟乳石洞，左肩毒箭余痛钻心，右手单持残锋铁剑借石柱布下绊索；洞外血影卫统领率六人涉水逼近。
2. 短兵诱杀：林玄借暗雾与滴水声误导方位，以裂纹酒葫芦声东击西，一剑斩断最前排暗桩手腕，顺势退入石洞深处暗道。
3. 远距伏笔回收（第12章）：暗道尽头赫然立着刻有九头蛇徽记的黑碑。林玄险些触碑之际想起老铁匠遗言，以心头血滴入无舌青铜铃耳，石门轰然开启。
4. 章末钩子：石门内寒气骤涌，追兵被迫止步，林玄从血影卫统领脱口而出的怒喝中，听出黑风峡惨案另有内应。`,

  dark_mystery: `【第42章细纲 · 诡谲悬疑】
1. 寒洞听风（承接第41章末）：钟乳石顶水滴声掩盖脚步，林玄按住发麻的左肩，察觉洞外血影卫并未急于强攻，而是在水面布设锁魂铜丝。
2. 暗道异象：林玄顺着石壁阴风退向洞底，摸到一座半埋在碎石里的九头蛇黑碑，碑缝竟渗出与玄阴寒毒同源的淡墨冷雾。
3. 青铜铃启禁（回收第12章伏笔）：危急关头林玄想起盲眼老铁匠临终嘱托，忍痛逼出心头血落入无舌青铜铃耳，无舌之铃竟无风自鸣，震退碑面死寂煞气。
4. 悬念收尾：暗门裂开一线，门内石案上赫然摆着一枚属于青云宗戒律堂的断玉牌。`,

  classical_elegance: `【第42章细纲 · 古风雅正】
1. 孤洞寒夜（承接第41章末）：十月深秋寒雾锁潭，林玄倚石勒紧肩伤布条，听洞外波澜轻响，知血影卫已合围潭岸。
2. 旧物生警：林玄退入幽深石廊，腰间师兄陆青山所留的裂纹酒葫芦轻磕岩壁，抬眸间见幽暗处一座九头蛇残碑矗立如鬼魅。
3. 滴血鸣铃（回收第12章伏笔）：追兵火光映红石壁，林玄忆起青州铁匠铺老翁遗言，以指尖心头血滴入无舌青铜铃，清越龙吟荡开陈年煞雾。
4. 余韵钩子：青石暗门缓缓启开，石廊深处剑意如潮，将血影卫的杀机阻隔门外。`,
}

const DRAFT_PARAGRAPHS: MockDraftParagraph[] = [
  {
    text: '钟乳石顶的水滴啪嗒砸在青石上，激起一圈极轻的回音。林玄背脊紧贴潮冷洞壁，左肩贯穿的箭伤正一跳一跳地泛着寒意，玄阴毒顺着血脉往下沉，整条左臂早已酸麻得抬不起半分。洞外寒潭水面传来了细碎的踩水声，血影卫统领沙哑的嗓音裹着夜雾钻了进来：“林小贼，这石洞不过十丈深，你还能钻进地底不成？”',
  },
  {
    text: '一瞬间，整个石洞的空气仿佛凝固了一般，林玄嘴角缓缓勾起一抹意味深长的弧度。他双臂齐齐发力稳稳架起残锋铁剑，反手将腰间那只裂纹青铜酒葫芦掷向右侧暗洼。葫芦撞上湿滑岩壁发出清脆碎响，冲在最前的两名血影卫果然上当，齐齐挥刀劈向空处。',
    gateWarning: {
      id: 'gw_01',
      paragraph_index: 1,
      category: 'state_continuity',
      severity: 'error',
      title: '状态连续性冲突：左手伤势未延续',
      excerpt: '他双臂齐齐发力稳稳架起残锋铁剑',
      reason:
        '第41章末及本段前文均明确林玄左肩中淬毒铁箭、左臂发麻失能，此处突然描写“双臂齐齐发力架起铁剑”，与 15 维状态快照「07 伤势与体能」矛盾。',
      suggestion: '建议改为“他单靠右手倒提残锋铁剑，借洞壁借力侧滑半步”。',
    },
    deslopDiff: {
      id: 'dd_01',
      paragraph_index: 1,
      slop_type: '高频套话',
      original_text: '一瞬间，整个石洞的空气仿佛凝固了一般，林玄嘴角缓缓勾起一抹意味深长的弧度。',
      suggested_text: '洞壁水滴坠落的回声陡然刺耳。林玄压低重心，右手拇指悄然顶开断剑剑格半寸。',
      reason: '“空气仿佛凝固”“嘴角勾起意味深长的弧度”属于高频 AI 套话，改为环境声响与拔剑微动作更具压迫感。',
    },
  },
  {
    text: '刀光落空的刹那，林玄贴着石笋阴影欺身而进，残剑自下而上斜撩，寒芒擦着黑衣人咽喉掠过，逼得对方仓促倒退撞翻同伴。借这半息空档，林玄毫不恋战，转身顺着石壁缝隙钻进洞底更深处的狭窄石廊。火把的橙红光芒很快在身后拉长，追兵的怒骂声紧咬着后背而来。',
  },
  {
    text: '石廊尽头没有退路，唯有半截入土的漆黑剑碑横亘眼前。火光微弱映照下，碑额赫然浮现出九头蛇盘绕断剑的阴刻徽记。他深吸了一口气，眼底闪过一丝极为复杂的神色，里面既有绝处逢生的震动，又夹杂着难以言说的警惕。林玄伸向碑面的手硬生生顿在半寸之外——三十章前盲眼老铁匠临终攥着他手腕的枯瘦力道，仿佛此刻又扣在了脉门上。',
    deslopDiff: {
      id: 'dd_02',
      paragraph_index: 3,
      slop_type: '翻译腔',
      original_text:
        '他深吸了一口气，眼底闪过一丝极为复杂的神色，里面既有绝处逢生的震动，又夹杂着难以言说的警惕。',
      suggested_text: '林玄呼吸猛地一滞，垂在身侧的右手无意识攥紧了衣角，目光死死钉在那道阴刻蛇眼上。',
      reason: '“深吸一口气 + 眼底闪过复杂神色，既有…又夹杂着…”是典型 AI 情绪说明书，改用生理反应与视线落点外化紧张感。',
    },
  },
  {
    text: '“不可赤手触碑，须以心头血滴入铃耳。”老人沙哑的遗言在耳畔炸开。身后箭矢破空声已至三步之内，林玄咬破舌尖，一缕腥热心头血混着指尖劲气，精准弹入怀中那只沉寂了整整三十章的无舌青铜铃。死寂多年的铜铃无舌自鸣，发出一声低沉清越的龙吟，黑碑表面翻涌的阴煞黑雾如遇烈阳，刹那向两侧退开。',
    gateWarning: {
      id: 'gw_02',
      paragraph_index: 4,
      category: 'open_loops',
      severity: 'warning',
      title: '长线伏笔回收校验（LOOP-007）· 建议核对细节',
      excerpt: '林玄咬破舌尖，一缕腥热心头血混着指尖劲气',
      reason:
        '已成功呼应第12章埋设的无舌青铜铃伏笔（跨度30章），但提示：通常“心头血”需由胸口逼出而非咬破舌尖（舌尖血与心头血在仙侠设定中等级不同），请确认是否保持设定严密。',
      suggestion: '可将“咬破舌尖”微调为“并指点向胸口檀中穴，逼出一滴殷红心头血”。',
    },
  },
  {
    text: '轰隆闷响自地底传来，黑碑向左侧移开三尺，露出一道泛着古旧剑气的青石暗门。林玄闪身掠入门内，反手扯断门侧机括。这一切的一切都预示着，某种不可逆转的命运齿轮已经悄然开始转动，一场前所未有的风暴即将席卷整个江湖。血影卫统领扑到闭合的石门前，气急败坏地一掌拍在碑面，嘶声吼道：“快传信给青云宗那位长老，黑风峡漏网的余孽进了剑冢内阁！”',
    deslopDiff: {
      id: 'dd_03',
      paragraph_index: 5,
      slop_type: '总结腔',
      original_text:
        '这一切的一切都预示着，某种不可逆转的命运齿轮已经悄然开始转动，一场前所未有的风暴即将席卷整个江湖。',
      suggested_text: '青石闸门轰然合拢，将洞外的火光与杀机彻底隔绝，唯有门缝透进的一缕微风还带着血腥铁锈味。',
      reason: '“这一切的一切”“命运齿轮开始转动”“风暴席卷江湖”属于重度 AI 总结升华腔，删去上帝视角议论并用关门瞬间收束更具画面感。',
    },
  },
]

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 内置 Mock SSE 模拟器（严格遵循 AGENTS.md 规定的 8 个标准事件）
 * 事件流：
 * step_change -> outline_delta -> wait_confirm（挂起等待人工点击）-> draft_delta
 * 并行旁路推送：gate_warning + deslop_diff（绝不阻塞 draft_delta 正文流）-> completed
 */
export function startMockWorkflowStream(params: {
  chapterNumber: number
  stylePreset: StylePresetId
  instruction: string
  onEvent: (msg: SSEEventMessage) => void
}): MockStreamController {
  const workflowId = `wf_mock_${Date.now().toString(36)}`
  const abortController = new AbortController()
  const { signal } = abortController

  let confirmResolver: ((editedOutline: string) => void) | null = null
  const waitForHumanConfirm = () =>
    new Promise<string>((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'))
        return
      }
      confirmResolver = resolve
      signal.addEventListener(
        'abort',
        () => {
          confirmResolver = null
          reject(new DOMException('Aborted', 'AbortError'))
        },
        { once: true }
      )
    })

  const emit = (msg: SSEEventMessage) => {
    if (!signal.aborted) {
      params.onEvent(msg)
    }
  }

  const run = async () => {
    try {
      // 1. step_change: 上下文检索
      emit({
        event: 'step_change',
        data: {
          workflow_id: workflowId,
          step: 'context_retrieval',
          label: '检索 15 维状态快照与未闭合伏笔',
          progress: 12,
        },
      })
      await wait(480, signal)

      // 2. step_change: 开始流式生成细纲
      emit({
        event: 'step_change',
        data: {
          workflow_id: workflowId,
          step: 'outline_generation',
          label: '正在流式推演本章细纲',
          progress: 28,
        },
      })

      const baseOutline = OUTLINE_TEMPLATES[params.stylePreset]
      const customNote = params.instruction.trim()
        ? `\n5. 作者附加指令落地：${params.instruction.trim()}`
        : ''
      const fullOutline = `${baseOutline}${customNote}`

      // 逐块推送 outline_delta
      const outlineChunkSize = 5
      for (let i = 0; i < fullOutline.length; i += outlineChunkSize) {
        const delta = fullOutline.slice(i, i + outlineChunkSize)
        emit({
          event: 'outline_delta',
          data: { workflow_id: workflowId, delta },
        })
        await wait(24, signal)
      }

      // 3. wait_confirm: 挂起工作流，等待人工微调并确认细纲
      emit({
        event: 'step_change',
        data: {
          workflow_id: workflowId,
          step: 'wait_confirm',
          label: '等待作者微调并确认细纲',
          progress: 45,
        },
      })
      emit({
        event: 'wait_confirm',
        data: {
          workflow_id: workflowId,
          outline_full: fullOutline,
          message: '细纲已生成完毕。你可以在右侧直接微调剧情节点，确认后启动流式正文写作。',
        },
      })

      // 阻塞等待人工确认
      await waitForHumanConfirm()

      // 4. step_change: 开始正文流式写作
      emit({
        event: 'step_change',
        data: {
          workflow_id: workflowId,
          step: 'drafting',
          label: '正文流式写入中（旁路门禁与去 AI 味并发检测）',
          progress: 65,
        },
      })

      let totalChars = 0
      let warningsCount = 0
      let deslopCount = 0
      const sidecarTimers: number[] = []

      signal.addEventListener(
        'abort',
        () => {
          sidecarTimers.forEach((id) => window.clearTimeout(id))
        },
        { once: true }
      )

      // 逐段流式写入 draft_delta；每写完关键段落即通过异步旁路定时器并发推送 gate_warning / deslop_diff，
      // 严禁阻塞正文流！
      for (let pIdx = 0; pIdx < DRAFT_PARAGRAPHS.length; pIdx++) {
        const para = DRAFT_PARAGRAPHS[pIdx]
        if (pIdx > 0) {
          emit({
            event: 'draft_delta',
            data: {
              workflow_id: workflowId,
              delta: '\n\n',
              paragraph_index: pIdx,
            },
          })
          await wait(90, signal)
        }

        const chunkSize = 3
        for (let c = 0; c < para.text.length; c += chunkSize) {
          const delta = para.text.slice(c, c + chunkSize)
          totalChars += delta.length
          emit({
            event: 'draft_delta',
            data: {
              workflow_id: workflowId,
              delta,
              paragraph_index: pIdx,
            },
          })
          await wait(28, signal)
        }

        // 旁路异步触发：在后续段落持续流式写入的同时推送 gate_warning 与 deslop_diff
        if (para.gateWarning) {
          const warningPayload = para.gateWarning
          warningsCount += 1
          const tId = window.setTimeout(() => {
            emit({
              event: 'gate_warning',
              data: { workflow_id: workflowId, warning: warningPayload },
            })
          }, 260)
          sidecarTimers.push(tId)
        }

        if (para.deslopDiff) {
          const diffPayload = para.deslopDiff
          deslopCount += 1
          const tId = window.setTimeout(() => {
            emit({
              event: 'deslop_diff',
              data: { workflow_id: workflowId, diff: diffPayload },
            })
          }, 420)
          sidecarTimers.push(tId)
        }
      }

      // 5. 等待尾段旁路检测全部推送完毕
      emit({
        event: 'step_change',
        data: {
          workflow_id: workflowId,
          step: 'sidecar_review',
          label: '正在收束旁路语义门禁与去 AI 味建议',
          progress: 92,
        },
      })
      await wait(650, signal)

      // 6. completed
      emit({
        event: 'step_change',
        data: {
          workflow_id: workflowId,
          step: 'completed',
          label: '本章流式生成与旁路审校已完成',
          progress: 100,
        },
      })
      emit({
        event: 'completed',
        data: {
          workflow_id: workflowId,
          total_chars: totalChars,
          warnings_count: warningsCount,
          deslop_count: deslopCount,
          version: 2,
        },
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      emit({
        event: 'error',
        data: {
          workflow_id: workflowId,
          code: 'MOCK_STREAM_ERROR',
          message: err instanceof Error ? err.message : '模拟写作流发生未知异常',
        },
      })
    }
  }

  void run()

  return {
    confirmOutline: (editedOutline: string) => {
      if (confirmResolver) {
        const resolve = confirmResolver
        confirmResolver = null
        resolve(editedOutline)
      }
    },
    cancel: () => {
      abortController.abort()
    },
  }
}

/**
 * 模拟工作流失败后调用 POST /api/v1/workflows/{workflow_id}/retry 从 step_artifacts 断点续传：
 * 跳过已持久化的上下文检索与细纲确认阶段，直接从 drafting 恢复流式正文与旁路审校。
 */
export function startMockWorkflowResumeStream(params: {
  workflowId: string
  onEvent: (msg: SSEEventMessage) => void
}): MockStreamController {
  const abortController = new AbortController()
  const { signal } = abortController

  const emit = (msg: SSEEventMessage) => {
    if (!signal.aborted) {
      params.onEvent(msg)
    }
  }

  const run = async () => {
    try {
      emit({
        event: 'step_change',
        data: {
          workflow_id: params.workflowId,
          step: 'drafting',
          label: '已从 step_artifacts 断点续传 · 恢复正文流式写入',
          progress: 62,
        },
      })
      await wait(320, signal)

      let totalChars = 0
      let warningsCount = 0
      let deslopCount = 0
      const sidecarTimers: number[] = []

      signal.addEventListener(
        'abort',
        () => {
          sidecarTimers.forEach((id) => window.clearTimeout(id))
        },
        { once: true }
      )

      for (let pIdx = 0; pIdx < DRAFT_PARAGRAPHS.length; pIdx++) {
        const para = DRAFT_PARAGRAPHS[pIdx]
        if (pIdx > 0) {
          emit({
            event: 'draft_delta',
            data: {
              workflow_id: params.workflowId,
              delta: '\n\n',
              paragraph_index: pIdx,
            },
          })
          await wait(70, signal)
        }

        const chunkSize = 4
        for (let c = 0; c < para.text.length; c += chunkSize) {
          const delta = para.text.slice(c, c + chunkSize)
          totalChars += delta.length
          emit({
            event: 'draft_delta',
            data: {
              workflow_id: params.workflowId,
              delta,
              paragraph_index: pIdx,
            },
          })
          await wait(22, signal)
        }

        if (para.gateWarning) {
          const warningPayload = para.gateWarning
          warningsCount += 1
          sidecarTimers.push(
            window.setTimeout(() => {
              emit({
                event: 'gate_warning',
                data: { workflow_id: params.workflowId, warning: warningPayload },
              })
            }, 220)
          )
        }

        if (para.deslopDiff) {
          const diffPayload = para.deslopDiff
          deslopCount += 1
          sidecarTimers.push(
            window.setTimeout(() => {
              emit({
                event: 'deslop_diff',
                data: { workflow_id: params.workflowId, diff: diffPayload },
              })
            }, 360)
          )
        }
      }

      emit({
        event: 'step_change',
        data: {
          workflow_id: params.workflowId,
          step: 'sidecar_review',
          label: '断点续传完成 · 收束旁路语义门禁与去 AI 味建议',
          progress: 94,
        },
      })
      await wait(550, signal)

      emit({
        event: 'step_change',
        data: {
          workflow_id: params.workflowId,
          step: 'completed',
          label: '断点续传与旁路审校已全部完成',
          progress: 100,
        },
      })
      emit({
        event: 'completed',
        data: {
          workflow_id: params.workflowId,
          total_chars: totalChars,
          warnings_count: warningsCount,
          deslop_count: deslopCount,
          version: 3,
        },
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      emit({
        event: 'error',
        data: {
          workflow_id: params.workflowId,
          code: 'RESUME_ERROR',
          message: err instanceof Error ? err.message : '断点续传异常',
        },
      })
    }
  }

  void run()

  return {
    confirmOutline: () => {},
    cancel: () => {
      abortController.abort()
    },
  }
}
