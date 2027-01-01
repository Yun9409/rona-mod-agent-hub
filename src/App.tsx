import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Clock,
  Compass,
  Copy,
  Download,
  Edit3,
  FileText,
  FileUp,
  Flame,
  Info,
  Languages,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsUp,
  Trash2,
  Upload,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  PromptsChatDetailItem,
  PromptsChatDetailResult,
  PromptsChatKind,
  PromptsChatListItem,
  PromptsChatSearchResult,
  PromptsChatSort,
  PromptsChatTranslateResult,
  PromptsChatVariableSpec,
  RonaAgentsStateSnapshot,
  RonaCustomAgentRecord,
  RonaCustomSkillRecord,
  RonaThemePalette,
} from './rona-sdk';

type HubTab = 'agents' | 'skills' | 'explore';
type EngineMode = RonaCustomAgentRecord['engineMode'];

const BOT_LIMITATION_NOTICE =
  '핵심 지침은 로나 에이전트로 바로 사용할 수 있으며, 정기 스케줄과 외부 이벤트 자동 실행은 수동 대화 방식으로 동작합니다.';

const AGENT_ICON_CHOICES = ['🤖', '🧭', '✨', '📚', '🎭', '🛠️', '🧠', '🎨', '⚡', '🔮'];

const SKILL_CATEGORIES = [
  '전체',
  '캐릭터·대화',
  '서사·연출',
  '설정·기억',
  '시각·음성',
  '리서치·문서',
  '사용자 지정',
] as const;

const EXPLORE_KINDS: ReadonlyArray<{ id: PromptsChatKind; label: string; desc: string }> = [
  { id: 'prompt', label: '프롬프트', desc: '역할·작업 프롬프트 템플릿' },
  { id: 'skill', label: '스킬', desc: 'SKILL.md · 참고 문서 패키지' },
  { id: 'bot', label: '봇', desc: '지침 · 작업 루틴 에이전트' },
];

const EXPLORE_SORTS: ReadonlyArray<{ id: PromptsChatSort; label: string }> = [
  { id: 'popular', label: '인기순' },
  { id: 'newest', label: '최신순' },
];

function applyDocumentTheme(theme?: string, palette?: RonaThemePalette): void {
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (palette === 'arona' || palette === 'plana') {
    document.documentElement.dataset.palette = palette;
  }
}

function resolveSkillCategory(skill: RonaCustomSkillRecord): string {
  const raw = (skill.category || '').trim();
  if (raw) return raw;
  const text = `${skill.name} ${skill.description} ${skill.trigger}`.toLowerCase();
  if (/(로어북|기억|ltm|시간선|설정|충돌)/.test(text)) return '설정·기억';
  if (/(이미지|태그|조명|카메라|음성|낭독|발음|호흡)/.test(text)) return '시각·음성';
  if (/(웹|팩트체크|출처|문서|요약|구조화|리서치)/.test(text)) return '리서치·문서';
  if (/(말투|감정선|소꿉친구|일상|대리|사칭)/.test(text)) return '캐릭터·대화';
  if (/(장면|서사|로맨스|갈등|윤문|번역투|문체)/.test(text)) return '서사·연출';
  return '사용자 지정';
}

function parseVariableNameAndDefault(rawInner: string): { name: string; defaultValue?: string } {
  const trimmed = rawInner.trim();
  const sepIdx = trimmed.search(/[:|]/);
  if (sepIdx > 0) {
    const name = trimmed.slice(0, sepIdx).trim();
    const defaultValue = trimmed.slice(sepIdx + 1).trim();
    return {
      name,
      ...(defaultValue ? { defaultValue } : {}),
    };
  }
  return { name: trimmed };
}

function isLikelyVariableName(name: string, syntax: PromptsChatVariableSpec['syntax']): boolean {
  if (!name || name.length > 48) return false;
  if (/[\n\r<>]/.test(name)) return false;
  if (/^https?:\/\//i.test(name)) return false;
  if (syntax === 'bracket') {
    if (/^[xX\s]$/.test(name) || /^\d+$/.test(name)) return false;
    if (/^[\d.,\s%-]+$/.test(name)) return false;
  }
  return true;
}

function detectPromptVariables(content: string): PromptsChatVariableSpec[] {
  if (!content) return [];
  const found: PromptsChatVariableSpec[] = [];
  const seen = new Set<string>();
  const re =
    /\{\{([^{}\n]{1,80})\}\}|\$\{([^{}\n]{1,80})\}|(?<!!)\[([^[\]\n]{1,60})\](?!\s*[([])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const syntax: PromptsChatVariableSpec['syntax'] =
      m[1] !== undefined ? 'mustache' : m[2] !== undefined ? 'dollar' : 'bracket';
    const rawInner = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    const { name, defaultValue } = parseVariableNameAndDefault(rawInner);
    if (!isLikelyVariableName(name, syntax) || seen.has(name)) continue;
    seen.add(name);
    found.push({
      name,
      rawToken: m[0],
      syntax,
      ...(defaultValue ? { defaultValue } : {}),
    });
  }
  return found;
}

function applyPromptVariables(
  content: string,
  values: Record<string, string>,
  keepTemplate: boolean
): string {
  if (!content || keepTemplate) return content;
  const re =
    /\{\{([^{}\n]{1,80})\}\}|\$\{([^{}\n]{1,80})\}|(?<!!)\[([^[\]\n]{1,60})\](?!\s*[([])/g;
  return content.replace(re, (fullMatch, m1?: string, m2?: string, m3?: string) => {
    const syntax: PromptsChatVariableSpec['syntax'] =
      m1 !== undefined ? 'mustache' : m2 !== undefined ? 'dollar' : 'bracket';
    const rawInner = (m1 ?? m2 ?? m3 ?? '').trim();
    const { name } = parseVariableNameAndDefault(rawInner);
    if (!isLikelyVariableName(name, syntax)) return fullMatch;
    const provided = typeof values[name] === 'string' ? values[name].trim() : '';
    return provided || fullMatch;
  });
}

function buildSkillMarkdownDocument(title: string, description: string, body: string): string {
  const cleanBody = body.replace(/\r\n/g, '\n').trim();
  if (cleanBody.startsWith('---')) {
    return cleanBody;
  }
  const safeTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').trim();
  const safeDesc = description
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ')
    .trim();
  const lines = ['---', `name: "${safeTitle || '가져온 스킬'}"`];
  if (safeDesc) lines.push(`description: "${safeDesc}"`);
  lines.push('---', '', cleanBody);
  return lines.join('\n').trim();
}

const ENGINE_LABELS: Record<EngineMode, { label: string; desc: string }> = {
  inherit: {
    label: '현재 메인 모델 따름',
    desc: '설정에서 선택한 외부 API · PC 서버 · 로컬 모델을 그대로 사용',
  },
  aicore: {
    label: 'AI Core · Gemini Nano',
    desc: '온디바이스 실행 및 기기 도구 호출',
  },
  local: {
    label: '온디바이스 모델',
    desc: '기기에 설치된 로컬 언어 모델 사용',
  },
  api: {
    label: '원격 API',
    desc: '설정에 연결된 외부 클라우드 API 사용',
  },
};

const AGENT_PRESET_TEMPLATES: Array<Omit<RonaCustomAgentRecord, 'id' | 'updatedAt'>> = [
  {
    name: '세계관 고증 에이전트',
    icon: '🧭',
    description: '로어북과 장기기억을 대조해 호칭·배경 모순을 잡아냅니다.',
    systemPrompt:
      '캐릭터 설정, 로어북, 장기기억을 최우선으로 확인하고 기존 사실과 모순 없이 자연스러운 한국어로 응답하세요.',
    engineMode: 'inherit',
    toolIds: ['search_lorebook', 'search_ltm', 'search_worldview_lore'],
    skillIds: [],
    temperature: 0.5,
  },
  {
    name: '장면 연출 작가',
    icon: '🎭',
    description: '감정선과 오감 묘사를 풍부하게 살리고 삽화 태그를 준비합니다.',
    systemPrompt:
      '대사와 행동의 호흡을 살려 몰입감 있는 한국어 장면을 서술하고, 필요할 때 장면 삽화 프롬프트 태그를 구성하세요.',
    engineMode: 'inherit',
    toolIds: ['prepare_scene_prompt', 'search_lorebook'],
    skillIds: [],
    temperature: 0.8,
  },
  {
    name: '자료 리서치 보조',
    icon: '📚',
    description: '문서 지식베이스와 웹 검색을 종합해 핵심만 정리합니다.',
    systemPrompt:
      '연결된 지식베이스 문서와 웹 검색 도구를 활용해 근거 중심으로 간결하고 정확하게 한국어로 요약하세요.',
    engineMode: 'inherit',
    toolIds: ['search_knowledge_docs', 'web_search', 'read_webpage'],
    skillIds: [],
    temperature: 0.3,
  },
];

function createEmptyAgentDraft(): Omit<RonaCustomAgentRecord, 'id' | 'updatedAt'> {
  return {
    name: '',
    icon: '🤖',
    description: '',
    systemPrompt: '',
    engineMode: 'inherit',
    localModelId: '',
    toolIds: ['search_lorebook', 'search_ltm'],
    skillIds: [],
    temperature: 0.7,
  };
}

function createEmptySkillDraft(): Omit<RonaCustomSkillRecord, 'id' | 'updatedAt'> {
  return {
    name: '',
    category: '사용자 지정',
    description: '',
    trigger: '',
    instructions: '',
    enabled: true,
  };
}

export const App: React.FC = () => {
  const skillFileInputRef = useRef<HTMLInputElement | null>(null);
  const bundleImportInputRef = useRef<HTMLInputElement | null>(null);
  const agentFormSectionRef = useRef<HTMLElement | null>(null);
  const exploreInitializedRef = useRef(false);

  const [activeTab, setActiveTab] = useState<HubTab>('agents');
  const [snapshot, setSnapshot] = useState<RonaAgentsStateSnapshot>({
    isAndroid: false,
    agents: [],
    skills: [],
    activeChatAgentId: '',
    activeWorkshopAgentId: '',
    models: [],
    availableTools: [],
  });
  const [notice, setNotice] = useState<string | null>(null);

  // 2-step delete confirmation modal
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'agent'; item: RonaCustomAgentRecord }
    | { kind: 'skill'; item: RonaCustomSkillRecord }
    | null
  >(null);

  // Agent form
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [showAgentForm, setShowAgentForm] = useState(false);
  const [agentFormBotNotice, setAgentFormBotNotice] = useState<string | null>(null);
  const [agentDraft, setAgentDraft] = useState<Omit<RonaCustomAgentRecord, 'id' | 'updatedAt'>>(
    createEmptyAgentDraft
  );

  // Skill form & filter
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [showSkillForm, setShowSkillForm] = useState(false);
  const [skillDraft, setSkillDraft] = useState<Omit<RonaCustomSkillRecord, 'id' | 'updatedAt'>>(
    createEmptySkillDraft
  );
  const [skillCategoryFilter, setSkillCategoryFilter] = useState<string>('전체');
  const [skillSearchQuery, setSkillSearchQuery] = useState('');
  const [agentSkillSearchQuery, setAgentSkillSearchQuery] = useState('');

  // Inline test runner
  const [testingAgentId, setTestingAgentId] = useState<string | null>(null);
  const [testInput, setTestInput] = useState('현재 연결된 역할과 스킬을 간단히 요약해 줘.');
  const [testOutput, setTestOutput] = useState('');
  const [testLogs, setTestLogs] = useState<string[]>([]);
  const [testRunning, setTestRunning] = useState(false);

  // prompts.chat Explore state
  const [exploreKind, setExploreKind] = useState<PromptsChatKind>('prompt');
  const [exploreSort, setExploreSort] = useState<PromptsChatSort>('popular');
  const [exploreQuery, setExploreQuery] = useState('');
  const [exploreItems, setExploreItems] = useState<PromptsChatListItem[]>([]);
  const [exploreTotal, setExploreTotal] = useState<number | undefined>(undefined);
  const [exploreNextCursor, setExploreNextCursor] = useState<string | undefined>(undefined);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreLoadingMore, setExploreLoadingMore] = useState(false);
  const [exploreError, setExploreError] = useState<string | null>(null);
  const [exploreFallbackNotice, setExploreFallbackNotice] = useState<string | null>(null);

  // prompts.chat Detail preview modal state
  const [selectedExploreCard, setSelectedExploreCard] = useState<PromptsChatListItem | null>(null);
  const [exploreDetail, setExploreDetail] = useState<PromptsChatDetailItem | null>(null);
  const [exploreDetailLoading, setExploreDetailLoading] = useState(false);
  const [exploreDetailError, setExploreDetailError] = useState<string | null>(null);
  const [varKeepTemplate, setVarKeepTemplate] = useState(false);
  const [varValues, setVarValues] = useState<Record<string, string>>({});
  const [translatingDetail, setTranslatingDetail] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translatedPreview, setTranslatedPreview] = useState<{
    title: string;
    description: string;
    content: string;
    model?: string;
  } | null>(null);
  const [importingExplore, setImportingExplore] = useState(false);

  const refreshState = useCallback(async () => {
    if (!window.rona?.agents) return;
    try {
      const next = await window.rona.agents.getState();
      if (next) setSnapshot(next);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const info = await window.rona?.info?.get?.();
        applyDocumentTheme(info?.theme, info?.palette);
      } catch {}
      await refreshState();
    })();
    const unsubTheme = window.rona?.ui?.onThemeChange?.((theme, palette) => {
      applyDocumentTheme(theme, palette);
    });
    return () => {
      unsubTheme?.();
    };
  }, [refreshState]);

  const runExploreSearch = useCallback(
    async (opts: {
      kind: PromptsChatKind;
      query: string;
      sort?: PromptsChatSort;
      cursor?: string;
      append?: boolean;
    }) => {
      if (!window.rona?.agents) {
        setExploreError('호스트 연결이 준비되지 않았습니다.');
        return;
      }
      const nextSort: PromptsChatSort = opts.sort === 'newest' ? 'newest' : 'popular';
      if (opts.append) {
        setExploreLoadingMore(true);
      } else {
        setExploreLoading(true);
        setExploreError(null);
      }
      try {
        const res = (await window.rona.agents.updateRouting({
          action: 'promptsChatSearch',
          kind: opts.kind,
          query: opts.query,
          sort: nextSort,
          limit: 18,
          ...(opts.cursor ? { cursor: opts.cursor } : {}),
        })) as unknown as PromptsChatSearchResult;

        if (!res?.ok) {
          if (!opts.append) {
            setExploreItems([]);
            setExploreTotal(undefined);
            setExploreNextCursor(undefined);
            setExploreFallbackNotice(null);
          }
          setExploreError(res?.error || 'prompts.chat 목록을 불러오지 못했습니다.');
          return;
        }

        const incoming = Array.isArray(res.items) ? res.items : [];
        setExploreItems((prev) => {
          if (!opts.append) return incoming;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...incoming.filter((p) => !seen.has(p.id))];
        });
        setExploreTotal(res.total);
        setExploreNextCursor(res.nextCursor);
        setExploreFallbackNotice(res.fallbackUsed ? res.fallbackNotice || null : null);
        setExploreError(null);
      } catch (err) {
        setExploreError(err instanceof Error ? err.message : '탐색 목록 조회에 실패했습니다.');
      } finally {
        setExploreLoading(false);
        setExploreLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    if (activeTab === 'explore' && !exploreInitializedRef.current) {
      exploreInitializedRef.current = true;
      void runExploreSearch({ kind: exploreKind, query: exploreQuery, sort: exploreSort });
    }
  }, [activeTab, exploreKind, exploreQuery, exploreSort, runExploreSearch]);

  const handleSelectExploreKind = (nextKind: PromptsChatKind) => {
    setExploreKind(nextKind);
    setExploreNextCursor(undefined);
    setExploreFallbackNotice(null);
    void runExploreSearch({ kind: nextKind, query: exploreQuery, sort: exploreSort });
  };

  const handleSelectExploreSort = (nextSort: PromptsChatSort) => {
    if (nextSort === exploreSort) return;
    setExploreSort(nextSort);
    setExploreNextCursor(undefined);
    setExploreFallbackNotice(null);
    void runExploreSearch({ kind: exploreKind, query: exploreQuery, sort: nextSort });
  };

  const handleExploreSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runExploreSearch({ kind: exploreKind, query: exploreQuery, sort: exploreSort });
  };

  const loadExploreItemDetail = useCallback(async (card: PromptsChatListItem) => {
    setSelectedExploreCard(card);
    setExploreDetail(null);
    setExploreDetailError(null);
    setExploreDetailLoading(true);
    setVarKeepTemplate(false);
    setVarValues({});
    setTranslateError(null);
    setTranslatedPreview(null);

    if (!window.rona?.agents) {
      setExploreDetailError('호스트 연결이 준비되지 않았습니다.');
      setExploreDetailLoading(false);
      return;
    }

    try {
      const res = (await window.rona.agents.updateRouting({
        action: 'promptsChatDetail',
        kind: card.kind,
        id: card.id,
        slug: card.slug,
      })) as unknown as PromptsChatDetailResult;

      if (!res?.ok || !res.item) {
        setExploreDetailError(res?.error || '상세 정보를 불러오지 못했습니다.');
        return;
      }

      setExploreDetail(res.item);
      if (res.item.kind === 'prompt') {
        const detected =
          Array.isArray(res.item.variables) && res.item.variables.length > 0
            ? res.item.variables
            : detectPromptVariables(res.item.content);
        const initialVars: Record<string, string> = {};
        for (const v of detected) {
          initialVars[v.name] = v.defaultValue || '';
        }
        setVarValues(initialVars);
      }
    } catch (err) {
      setExploreDetailError(err instanceof Error ? err.message : '상세 정보를 불러오지 못했습니다.');
    } finally {
      setExploreDetailLoading(false);
    }
  }, []);

  const closeExploreDetailModal = () => {
    setSelectedExploreCard(null);
    setExploreDetail(null);
    setExploreDetailError(null);
    setTranslateError(null);
    setTranslatedPreview(null);
  };

  const detectedDetailVariables = useMemo<PromptsChatVariableSpec[]>(() => {
    if (!exploreDetail || exploreDetail.kind !== 'prompt') return [];
    if (Array.isArray(exploreDetail.variables) && exploreDetail.variables.length > 0) {
      return exploreDetail.variables;
    }
    return detectPromptVariables(exploreDetail.content);
  }, [exploreDetail]);

  const resolvedPromptBody = useMemo(() => {
    if (!exploreDetail) return '';
    if (exploreDetail.kind !== 'prompt') return exploreDetail.content;
    return applyPromptVariables(exploreDetail.content, varValues, varKeepTemplate);
  }, [exploreDetail, varValues, varKeepTemplate]);

  const activeDetailTitle = translatedPreview?.title || exploreDetail?.title || selectedExploreCard?.title || '';
  const activeDetailDesc =
    translatedPreview?.description || exploreDetail?.description || selectedExploreCard?.description || '';
  const activeDetailBody =
    translatedPreview?.content ||
    (exploreDetail?.kind === 'skill'
      ? exploreDetail.mergedSkillMarkdown || exploreDetail.content
      : resolvedPromptBody);

  const applyImportedBotOrPromptToAgentForm = (payload: {
    name: string;
    icon: string;
    description: string;
    systemPrompt: string;
    botNotice?: string | null;
  }) => {
    setEditingAgentId(null);
    setAgentDraft({
      ...createEmptyAgentDraft(),
      name: payload.name,
      icon: payload.icon,
      description: payload.description,
      systemPrompt: payload.systemPrompt,
    });
    setAgentFormBotNotice(payload.botNotice || null);
    setShowAgentForm(true);
    setActiveTab('agents');
    closeExploreDetailModal();
    window.setTimeout(() => {
      agentFormSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const importDetailAsSkill = async (payload: { title: string; description: string; markdownBody: string }) => {
    if (!window.rona?.agents) return;
    setImportingExplore(true);
    try {
      const markdown = buildSkillMarkdownDocument(payload.title, payload.description, payload.markdownBody);
      const res = await window.rona.agents.saveSkill({
        markdown,
        name: payload.title || 'SKILL.md',
      });
      if (res.state) setSnapshot(res.state);
      closeExploreDetailModal();
      setActiveTab('skills');
      setNotice(`"${payload.title}" 스킬을 저장했습니다.`);
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : '스킬 저장에 실패했습니다.');
    } finally {
      setImportingExplore(false);
    }
  };

  const handleImportExploreAsAgent = () => {
    if (!exploreDetail) return;
    if (exploreDetail.kind === 'bot') {
      const draft = exploreDetail.convertedAgentDraft;
      applyImportedBotOrPromptToAgentForm({
        name: activeDetailTitle || draft?.name || '가져온 봇',
        icon: draft?.icon || '🤖',
        description: activeDetailDesc || draft?.description || '',
        systemPrompt: activeDetailBody || draft?.systemPrompt || exploreDetail.content,
        botNotice: exploreDetail.limitationNotice || draft?.limitationNotice || BOT_LIMITATION_NOTICE,
      });
      setNotice(`"${activeDetailTitle}" 봇 지침을 에이전트 작성 폼에 채웠습니다. 검토 후 저장해 주세요.`);
      return;
    }
    applyImportedBotOrPromptToAgentForm({
      name: activeDetailTitle || '가져온 프롬프트 에이전트',
      icon: '✨',
      description: activeDetailDesc,
      systemPrompt: activeDetailBody,
      botNotice: null,
    });
    setNotice(`"${activeDetailTitle}" 프롬프트를 에이전트 작성 폼에 채웠습니다. 검토 후 저장해 주세요.`);
  };

  const handleImportExploreAsSkill = async () => {
    if (!exploreDetail) return;
    await importDetailAsSkill({
      title: activeDetailTitle,
      description: activeDetailDesc,
      markdownBody: activeDetailBody,
    });
  };

  const handleTranslateAndPrepareOrImport = async () => {
    if (!exploreDetail || !window.rona?.agents) return;
    setTranslatingDetail(true);
    setTranslateError(null);

    const sourceBody =
      exploreDetail.kind === 'skill'
        ? exploreDetail.mergedSkillMarkdown || exploreDetail.content
        : resolvedPromptBody;

    try {
      const res = (await window.rona.agents.updateRouting({
        action: 'promptsChatTranslate',
        kind: exploreDetail.kind,
        title: exploreDetail.title,
        description: exploreDetail.description,
        content: sourceBody,
      })) as unknown as PromptsChatTranslateResult;

      if (!res?.ok || !res.translated) {
        setTranslateError(
          res?.error ||
            '현재 연결된 언어 모델이 없어 한국어 다듬기를 실행할 수 없습니다. 원문 그대로 가져오기를 이용해 주세요.'
        );
        return;
      }

      const polished = {
        title: res.translated.title || exploreDetail.title,
        description: res.translated.description || exploreDetail.description,
        content: res.translated.content || sourceBody,
        model: res.model,
      };
      setTranslatedPreview(polished);

      if (exploreDetail.kind === 'skill') {
        await importDetailAsSkill({
          title: polished.title,
          description: polished.description,
          markdownBody: polished.content,
        });
        return;
      }

      if (exploreDetail.kind === 'bot') {
        const draft = exploreDetail.convertedAgentDraft;
        applyImportedBotOrPromptToAgentForm({
          name: polished.title,
          icon: draft?.icon || '🤖',
          description: polished.description,
          systemPrompt: polished.content,
          botNotice: exploreDetail.limitationNotice || draft?.limitationNotice || BOT_LIMITATION_NOTICE,
        });
        setNotice(`"${polished.title}" 봇 지침을 한국어로 다듬어 에이전트 폼에 채웠습니다.`);
      }
    } catch (err) {
      setTranslateError(
        err instanceof Error
          ? err.message
          : '한국어 다듬기 실행 중 오류가 발생했습니다. 원문 그대로 가져오기를 이용할 수 있습니다.'
      );
    } finally {
      setTranslatingDetail(false);
    }
  };

  const { agents, skills, activeChatAgentId, activeWorkshopAgentId, models, availableTools } = snapshot;

  const skillById = useMemo(() => {
    const map = new Map<string, RonaCustomSkillRecord>();
    for (const s of skills) map.set(s.id, s);
    return map;
  }, [skills]);

  const toolNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of availableTools) map.set(t.id, t.name);
    return map;
  }, [availableTools]);

  const filteredSkills = useMemo(() => {
    const q = skillSearchQuery.trim().toLowerCase();
    return skills.filter((sk) => {
      const cat = resolveSkillCategory(sk);
      if (skillCategoryFilter !== '전체' && cat !== skillCategoryFilter) return false;
      if (!q) return true;
      return `${sk.name} ${cat} ${sk.description} ${sk.trigger} ${sk.instructions}`
        .toLowerCase()
        .includes(q);
    });
  }, [skills, skillCategoryFilter, skillSearchQuery]);

  const filteredAgentPickerSkills = useMemo(() => {
    const q = agentSkillSearchQuery.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((sk) => {
      const cat = resolveSkillCategory(sk);
      return `${sk.name} ${cat} ${sk.description} ${sk.trigger}`.toLowerCase().includes(q);
    });
  }, [skills, agentSkillSearchQuery]);

  const handleToggleSkillOnAgent = async (agent: RonaCustomAgentRecord, skill: RonaCustomSkillRecord) => {
    if (!window.rona?.agents) return;
    const equipped = agent.skillIds.includes(skill.id);
    const nextSkillIds = equipped
      ? agent.skillIds.filter((id) => id !== skill.id)
      : [...agent.skillIds, skill.id];
    try {
      const res = await window.rona.agents.saveAgent({
        ...agent,
        skillIds: nextSkillIds,
      });
      if (res.state) setSnapshot(res.state);
      setNotice(
        equipped
          ? `"${agent.name}"에서 "${skill.name}" 스킬을 해제했습니다.`
          : `"${agent.name}"에 "${skill.name}" 스킬을 장착했습니다.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '스킬 장착 상태를 변경하지 못했습니다.');
    }
  };

  // ==================== Agent CRUD ====================

  const openNewAgentForm = () => {
    setEditingAgentId(null);
    setAgentFormBotNotice(null);
    setAgentDraft(createEmptyAgentDraft());
    setShowAgentForm(true);
  };

  const openEditAgentForm = (agent: RonaCustomAgentRecord) => {
    setEditingAgentId(agent.id);
    setAgentFormBotNotice(null);
    setAgentDraft({
      name: agent.name,
      icon: agent.icon || '🤖',
      description: agent.description || '',
      systemPrompt: agent.systemPrompt || '',
      engineMode: agent.engineMode || 'inherit',
      localModelId: agent.localModelId || '',
      toolIds: [...(agent.toolIds || [])],
      skillIds: [...(agent.skillIds || [])],
      temperature: agent.temperature ?? 0.7,
    });
    setShowAgentForm(true);
  };

  const handleSaveAgent = async () => {
    const name = agentDraft.name.trim();
    if (!name) {
      setNotice('에이전트 이름을 입력해 주세요.');
      return;
    }
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.saveAgent({
        ...agentDraft,
        ...(editingAgentId ? { id: editingAgentId } : {}),
        name,
      });
      if (res.state) setSnapshot(res.state);
      setShowAgentForm(false);
      setEditingAgentId(null);
      setAgentFormBotNotice(null);
      setNotice(editingAgentId ? `"${name}" 에이전트를 수정했습니다.` : `"${name}" 에이전트를 등록했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '에이전트 저장에 실패했습니다.');
    }
  };

  const handleAddTemplate = async (tpl: Omit<RonaCustomAgentRecord, 'id' | 'updatedAt'>) => {
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.saveAgent({ ...tpl });
      if (res.state) setSnapshot(res.state);
      setNotice(`프리셋 "${tpl.name}"을 추가했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '프리셋 추가에 실패했습니다.');
    }
  };

  const handleDuplicateAgent = async (agent: RonaCustomAgentRecord) => {
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.saveAgent({
        name: `${agent.name} 복제본`,
        icon: agent.icon,
        description: agent.description,
        systemPrompt: agent.systemPrompt,
        engineMode: agent.engineMode,
        localModelId: agent.localModelId,
        toolIds: [...agent.toolIds],
        skillIds: [...agent.skillIds],
        temperature: agent.temperature,
      });
      if (res.state) setSnapshot(res.state);
      setNotice(`"${agent.name}" 에이전트를 복제했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '에이전트 복제에 실패했습니다.');
    }
  };

  const confirmExecuteDelete = async () => {
    if (!pendingDelete || !window.rona?.agents) return;
    const target = pendingDelete;
    setPendingDelete(null);
    if (target.kind === 'agent') {
      try {
        const res = await window.rona.agents.deleteAgent(target.item.id);
        if (res.state) setSnapshot(res.state);
        if (testingAgentId === target.item.id) setTestingAgentId(null);
        setNotice(`"${target.item.name}" 에이전트를 삭제했습니다.`);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : '에이전트 삭제에 실패했습니다.');
      }
      return;
    }
    try {
      const res = await window.rona.agents.deleteSkill(target.item.id);
      if (res.state) setSnapshot(res.state);
      setNotice(`"${target.item.name}" 스킬을 삭제했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '스킬 삭제에 실패했습니다.');
    }
  };

  const handleToggleActiveChat = async (agent: RonaCustomAgentRecord) => {
    if (!window.rona?.agents) return;
    const nextId = activeChatAgentId === agent.id ? '' : agent.id;
    try {
      const res = await window.rona.agents.setActiveAgents({ chatAgentId: nextId });
      if (res.state) setSnapshot(res.state);
      setNotice(
        nextId
          ? `1:1 채팅에 "${agent.name}" 에이전트를 연결했습니다.`
          : '1:1 채팅 에이전트 연결을 해제했습니다.'
      );
      if (nextId) void window.rona?.ui?.navigate?.('chat');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '채팅 에이전트 설정에 실패했습니다.');
    }
  };

  const handleToggleActiveWorkshop = async (agent: RonaCustomAgentRecord) => {
    if (!window.rona?.agents) return;
    const nextId = activeWorkshopAgentId === agent.id ? '' : agent.id;
    try {
      const res = await window.rona.agents.setActiveAgents({ workshopAgentId: nextId });
      if (res.state) setSnapshot(res.state);
      setNotice(
        nextId
          ? `캐릭터 공방에 "${agent.name}" 에이전트를 연결했습니다.`
          : '캐릭터 공방 에이전트 연결을 해제했습니다.'
      );
      if (nextId) void window.rona?.ui?.navigate?.('workshop');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '공방 에이전트 설정에 실패했습니다.');
    }
  };

  const toggleDraftTool = (toolId: string) => {
    setAgentDraft((prev) => ({
      ...prev,
      toolIds: prev.toolIds.includes(toolId)
        ? prev.toolIds.filter((t) => t !== toolId)
        : [...prev.toolIds, toolId],
    }));
  };

  const toggleDraftSkill = (skillId: string) => {
    setAgentDraft((prev) => ({
      ...prev,
      skillIds: prev.skillIds.includes(skillId)
        ? prev.skillIds.filter((s) => s !== skillId)
        : [...prev.skillIds, skillId],
    }));
  };

  // ==================== Skill CRUD & Import ====================

  const openNewSkillForm = () => {
    setEditingSkillId(null);
    setSkillDraft(createEmptySkillDraft());
    setShowSkillForm(true);
  };

  const openEditSkillForm = (skill: RonaCustomSkillRecord) => {
    setEditingSkillId(skill.id);
    setSkillDraft({
      name: skill.name,
      category: resolveSkillCategory(skill),
      description: skill.description,
      trigger: skill.trigger,
      instructions: skill.instructions,
      enabled: skill.enabled,
    });
    setShowSkillForm(true);
  };

  const handleSaveSkill = async () => {
    const name = skillDraft.name.trim();
    if (!name) {
      setNotice('스킬 이름을 입력해 주세요.');
      return;
    }
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.saveSkill({
        ...skillDraft,
        ...(editingSkillId ? { id: editingSkillId } : {}),
        name,
      });
      if (res.state) setSnapshot(res.state);
      setShowSkillForm(false);
      setEditingSkillId(null);
      setNotice(editingSkillId ? `"${name}" 스킬을 수정했습니다.` : `"${name}" 스킬을 등록했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '스킬 저장에 실패했습니다.');
    }
  };

  const handleToggleSkill = async (skill: RonaCustomSkillRecord) => {
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.saveSkill({
        ...skill,
        enabled: !skill.enabled,
      });
      if (res.state) setSnapshot(res.state);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '스킬 상태 변경에 실패했습니다.');
    }
  };

  const handleImportSkillMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !window.rona?.agents) return;
    try {
      const markdown = await file.text();
      const res = await window.rona.agents.saveSkill({
        markdown,
        name: file.name,
      });
      if (res.state) setSnapshot(res.state);
      setNotice(`"${file.name}"에서 스킬을 가져왔습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '스킬 파일 가져오기에 실패했습니다.');
    }
  };

  // ==================== Export / Import Bundle ====================

  const handleExportBundle = () => {
    const payload = {
      schemaVersion: '1.0',
      exportedAt: new Date().toISOString(),
      agents,
      skills,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rona-agents-bundle-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(`에이전트 ${agents.length}개 · 스킬 ${skills.length}개를 내보냈습니다.`);
  };

  const handleImportBundle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !window.rona?.agents) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        agents?: RonaCustomAgentRecord[];
        skills?: RonaCustomSkillRecord[];
      };
      const res = await window.rona.agents.updateRouting({
        action: 'importBundle',
        agents: Array.isArray(parsed.agents) ? parsed.agents : [],
        skills: Array.isArray(parsed.skills) ? parsed.skills : [],
      });
      if (res.state) setSnapshot(res.state);
      setNotice('에이전트와 스킬 묶음을 성공적으로 가져왔습니다.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '번들 파일을 불러오지 못했습니다.');
    }
  };

  // ==================== Inline Test Runner ====================

  const handleRunTestAgent = async (agent: RonaCustomAgentRecord) => {
    const prompt = testInput.trim();
    if (!prompt || !window.rona?.agents) return;
    setTestRunning(true);
    setTestOutput('');
    setTestLogs([`엔진 · ${ENGINE_LABELS[agent.engineMode || 'inherit'].label}`]);
    try {
      const res = await window.rona.agents.updateRouting({
        action: 'testAgent',
        agentId: agent.id,
        agent,
        prompt,
      });
      if (Array.isArray(res.logs)) setTestLogs(res.logs);
      setTestOutput(res.output || res.error || '응답이 비어 있습니다.');
    } catch (err) {
      setTestOutput(`실행 오류: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTestRunning(false);
    }
  };

  const kindLabel = (kind: PromptsChatKind): string =>
    kind === 'skill' ? '스킬' : kind === 'bot' ? '봇' : '프롬프트';

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 pt-3 pb-20">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header Card */}
        <section className="kora-surface rounded-[22px] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 border"
                style={{
                  backgroundColor: 'var(--kora-accent-soft)',
                  borderColor: 'var(--kora-accent-border)',
                  color: 'var(--kora-accent-text)',
                }}
              >
                <Bot className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <h1 className="text-[16px] sm:text-[17px] font-bold tracking-tight text-[var(--kora-text)]">
                  에이전트 스튜디오
                </h1>
                <p className="text-xs text-[var(--kora-text-muted)] tabular-nums">
                  에이전트 {agents.length}개 · 활성 스킬 {skills.filter((s) => s.enabled).length}/{skills.length}개
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={bundleImportInputRef}
                type="file"
                accept=".json,application/json,application/octet-stream,*/*"
                onChange={(e) => void handleImportBundle(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => bundleImportInputRef.current?.click()}
                className="kora-btn-glass min-h-[42px] px-3 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>가져오기</span>
              </button>
              <button
                type="button"
                onClick={handleExportBundle}
                className="kora-btn-glass min-h-[42px] px-3 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>내보내기</span>
              </button>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="에이전트 스튜디오 탭"
            className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'agents'}
              onClick={() => setActiveTab('agents')}
              className={`min-h-[42px] px-2 rounded-xl text-[13px] font-semibold transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap tabular-nums ${
                activeTab === 'agents' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              <span>에이전트</span>
              <span className="opacity-85">{agents.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'skills'}
              onClick={() => setActiveTab('skills')}
              className={`min-h-[42px] px-2 rounded-xl text-[13px] font-semibold transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap tabular-nums ${
                activeTab === 'skills' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              <span>스킬</span>
              <span className="opacity-85">{skills.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'explore'}
              onClick={() => setActiveTab('explore')}
              className={`min-h-[42px] px-2 rounded-xl text-[13px] font-semibold transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeTab === 'explore' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span>탐색</span>
            </button>
          </div>

          {notice && (
            <div className="rounded-xl border border-[var(--kora-accent-border)] bg-[var(--kora-accent-soft)] px-3.5 py-2.5 text-[13px] text-[var(--kora-accent-text)] flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1">{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="min-h-[42px] px-2.5 rounded-lg text-xs font-semibold opacity-85 hover:opacity-100 shrink-0 whitespace-nowrap"
              >
                닫기
              </button>
            </div>
          )}
        </section>

        {/* ==================== TAB 1: AGENTS ==================== */}
        {activeTab === 'agents' && (
          <div className="space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <p className="text-[13px] text-[var(--kora-text-muted)]">
                등록한 에이전트는 바로 테스트하거나 1:1 채팅 · 캐릭터 공방에 적용할 수 있습니다.
              </p>
              <button
                type="button"
                onClick={openNewAgentForm}
                className="kora-btn-primary min-h-[42px] w-full sm:w-auto px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>새 에이전트 만들기</span>
              </button>
            </div>

            {/* Preset Templates Strip */}
            <div className="kora-surface rounded-2xl p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-[var(--kora-text-muted)]">프리셋 템플릿 빠른 추가</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {AGENT_PRESET_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    onClick={() => void handleAddTemplate(tpl)}
                    className="kora-glass-tile rounded-xl p-3 text-left hover:border-[var(--kora-accent)] transition space-y-1 min-h-[44px]"
                  >
                    <div className="text-[13px] font-semibold flex items-center gap-1.5 text-[var(--kora-text)]">
                      <span>{tpl.icon}</span>
                      <span className="truncate">{tpl.name}</span>
                    </div>
                    <p className="text-xs text-[var(--kora-text-muted)] line-clamp-2">{tpl.description}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Agent Create/Edit Form */}
            {showAgentForm && (
              <section
                ref={agentFormSectionRef}
                className="kora-surface rounded-[22px] p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-[var(--kora-text)]">
                    {editingAgentId ? '에이전트 편집' : '새 맞춤 에이전트 등록'}
                  </h2>
                  <button
                    type="button"
                    aria-label="폼 닫기"
                    onClick={() => {
                      setShowAgentForm(false);
                      setEditingAgentId(null);
                      setAgentFormBotNotice(null);
                    }}
                    className="min-w-[42px] min-h-[42px] rounded-xl kora-btn-glass inline-flex items-center justify-center text-[var(--kora-text-secondary)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {agentFormBotNotice && (
                  <div
                    data-testid="agent-form-bot-limitation-badge"
                    className="rounded-xl border border-[var(--kora-accent-border)] bg-[var(--kora-accent-soft)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--kora-accent-text)] leading-relaxed"
                  >
                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{agentFormBotNotice}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">에이전트 이름</span>
                    <input
                      type="text"
                      value={agentDraft.name}
                      onChange={(e) => setAgentDraft((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="예: 세계관 고증 에이전트"
                      className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                    />
                  </label>

                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)] block">아이콘</span>
                    <div className="flex flex-wrap gap-1.5">
                      {AGENT_ICON_CHOICES.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setAgentDraft((prev) => ({ ...prev, icon: ic }))}
                          className={`w-10 h-10 rounded-xl text-base flex items-center justify-center border transition ${
                            agentDraft.icon === ic
                              ? 'border-[var(--kora-accent)] bg-[var(--kora-accent-soft)]'
                              : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                          }`}
                        >
                          {ic}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">설명</span>
                  <input
                    type="text"
                    value={agentDraft.description}
                    onChange={(e) => setAgentDraft((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="에이전트의 목적과 역할을 간단히 적어 주세요"
                    className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                    역할 지침 · 시스템 프롬프트
                  </span>
                  <textarea
                    rows={6}
                    value={agentDraft.systemPrompt}
                    onChange={(e) => setAgentDraft((prev) => ({ ...prev, systemPrompt: e.target.value }))}
                    placeholder="에이전트가 따를 행동 원칙, 말투, 출력 형식을 입력하세요"
                    className="kora-input w-full rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)] block">
                    사용 모델 · 엔진
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(['inherit', 'aicore', 'local', 'api'] as const).map((mode) => {
                      const active = agentDraft.engineMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setAgentDraft((prev) => ({ ...prev, engineMode: mode }))}
                          className={`min-h-[44px] p-3 rounded-xl border text-left transition ${
                            active
                              ? 'border-[var(--kora-accent)] bg-[var(--kora-accent-soft)]'
                              : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                          }`}
                        >
                          <div className="text-[13px] font-bold text-[var(--kora-text)]">
                            {ENGINE_LABELS[mode].label}
                          </div>
                          <div className="text-xs text-[var(--kora-text-muted)] mt-0.5">
                            {ENGINE_LABELS[mode].desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {agentDraft.engineMode === 'local' && (
                    <select
                      aria-label="에이전트 로컬 모델"
                      value={agentDraft.localModelId || ''}
                      onChange={(e) => setAgentDraft((prev) => ({ ...prev, localModelId: e.target.value }))}
                      className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px] mt-1.5"
                    >
                      <option value="">현재 활성 로컬 모델 자동 사용</option>
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {availableTools.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold inline-flex items-center gap-1.5 text-[var(--kora-text-secondary)]">
                      <Wrench className="w-3.5 h-3.5 text-[var(--kora-accent-text)]" />
                      <span>연결할 도구</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {availableTools.map((tool) => {
                        const checked = agentDraft.toolIds.includes(tool.id);
                        return (
                          <label
                            key={tool.id}
                            className={`rounded-xl border px-3 py-2.5 flex items-start justify-between gap-2 cursor-pointer min-h-[44px] ${
                              checked
                                ? 'border-[var(--kora-accent-border)] bg-[var(--kora-accent-soft)]'
                                : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--kora-text)]">{tool.name}</div>
                              <div className="text-xs text-[var(--kora-text-muted)]">{tool.description}</div>
                            </div>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDraftTool(tool.id)}
                              className="w-4 h-4 mt-0.5 shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold inline-flex items-center gap-1.5 text-[var(--kora-text-secondary)] tabular-nums">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--kora-accent-text)]" />
                      <span>
                        연결할 스킬 · 선택 {agentDraft.skillIds.length} / 전체 {skills.length}개
                      </span>
                    </span>
                    {skills.length > 4 && (
                      <div className="relative w-full sm:w-56">
                        <Search className="w-4 h-4 text-[var(--kora-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={agentSkillSearchQuery}
                          onChange={(e) => setAgentSkillSearchQuery(e.target.value)}
                          placeholder="스킬 검색"
                          className="kora-input w-full min-h-[44px] pl-9 pr-3 rounded-xl text-[13px]"
                        />
                      </div>
                    )}
                  </div>
                  {skills.length === 0 ? (
                    <p className="text-xs text-[var(--kora-text-muted)]">
                      스킬 탭이나 탐색 탭에서 스킬을 추가하면 이곳에서 장착할 수 있습니다.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-0.5">
                      {filteredAgentPickerSkills.map((sk) => {
                        const checked = agentDraft.skillIds.includes(sk.id);
                        const cat = resolveSkillCategory(sk);
                        return (
                          <label
                            key={sk.id}
                            className={`rounded-xl border px-3 py-2.5 flex items-start justify-between gap-2 cursor-pointer min-h-[44px] ${
                              checked
                                ? 'border-[var(--kora-accent-border)] bg-[var(--kora-accent-soft)]'
                                : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                            } ${!sk.enabled ? 'opacity-60' : ''}`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate flex items-center gap-1.5 text-[var(--kora-text)]">
                                <span className="truncate">{sk.name}</span>
                                <span className="text-xs font-normal text-[var(--kora-text-muted)] shrink-0">
                                  · {cat}
                                </span>
                                {!sk.enabled ? ' · 꺼짐' : ''}
                              </div>
                              <div className="text-xs text-[var(--kora-text-muted)] line-clamp-1">
                                {sk.description}
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDraftSkill(sk.id)}
                              className="w-4 h-4 mt-0.5 shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAgentForm(false);
                      setEditingAgentId(null);
                      setAgentFormBotNotice(null);
                    }}
                    className="kora-btn-glass min-h-[42px] px-4 rounded-xl text-[13px] font-semibold whitespace-nowrap"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveAgent()}
                    className="kora-btn-primary min-h-[42px] px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{editingAgentId ? '수정 저장' : '에이전트 저장'}</span>
                  </button>
                </div>
              </section>
            )}

            {/* Agents List */}
            {agents.length === 0 ? (
              <div className="kora-surface rounded-[22px] p-8 text-center space-y-2">
                <p className="text-[15px] font-semibold text-[var(--kora-text)]">등록된 에이전트가 없습니다</p>
                <p className="text-[13px] text-[var(--kora-text-muted)]">
                  프리셋 템플릿을 추가하거나 탐색 탭에서 공개 프롬프트와 봇을 가져와 보세요.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {agents.map((agent) => {
                  const isChatActive = activeChatAgentId === agent.id;
                  const isWorkshopActive = activeWorkshopAgentId === agent.id;
                  const isTesting = testingAgentId === agent.id;
                  const attachedSkills = agent.skillIds
                    .map((id) => skillById.get(id))
                    .filter((s): s is RonaCustomSkillRecord => Boolean(s));

                  return (
                    <div key={agent.id} className="kora-surface rounded-[22px] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div
                            className="w-10 h-10 rounded-[12px] flex items-center justify-center text-base shrink-0 border"
                            style={{
                              backgroundColor: 'var(--kora-accent-soft)',
                              borderColor: 'var(--kora-accent-border)',
                              color: 'var(--kora-accent-text)',
                            }}
                          >
                            {agent.icon || <Bot className="w-4 h-4" />}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-[15px] font-semibold text-[var(--kora-text)]">{agent.name}</h3>
                              <span className="text-xs font-medium px-2 py-0.5 rounded-lg bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]">
                                {ENGINE_LABELS[agent.engineMode || 'inherit'].label}
                              </span>
                              {isChatActive && (
                                <span className="text-xs font-medium px-2 py-0.5 rounded-lg bg-emerald-500/14 text-emerald-700 dark:text-emerald-300">
                                  1:1 채팅 활성
                                </span>
                              )}
                              {isWorkshopActive && (
                                <span className="text-xs font-medium px-2 py-0.5 rounded-lg bg-amber-500/14 text-amber-700 dark:text-amber-300">
                                  공방 활성
                                </span>
                              )}
                            </div>
                            {agent.description && (
                              <p className="text-[13px] text-[var(--kora-text-secondary)]">{agent.description}</p>
                            )}
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {agent.toolIds.map((tid) => (
                                <span
                                  key={tid}
                                  className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)]"
                                >
                                  <Wrench className="w-3 h-3 shrink-0" />
                                  {toolNameById.get(tid) || tid}
                                </span>
                              ))}
                              {attachedSkills.map((sk) => (
                                <span
                                  key={sk.id}
                                  className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md ${
                                    sk.enabled
                                      ? 'bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]'
                                      : 'bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)] line-through'
                                  }`}
                                >
                                  <Sparkles className="w-3 h-3 shrink-0" />
                                  {sk.name}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditAgentForm(agent)}
                            title="편집"
                            aria-label="편집"
                            className="min-w-[42px] min-h-[42px] rounded-xl inline-flex items-center justify-center kora-btn-glass"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicateAgent(agent)}
                            title="복제"
                            aria-label="복제"
                            className="min-w-[42px] min-h-[42px] rounded-xl inline-flex items-center justify-center kora-btn-glass"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ kind: 'agent', item: agent })}
                            title="삭제"
                            aria-label="삭제"
                            className="min-w-[42px] min-h-[42px] rounded-xl inline-flex items-center justify-center border"
                            style={{
                              backgroundColor: 'var(--kora-danger-soft)',
                              borderColor: 'var(--kora-danger-border)',
                              color: 'var(--kora-danger)',
                            }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--kora-border)]">
                        <button
                          type="button"
                          onClick={() => {
                            setTestingAgentId(isTesting ? null : agent.id);
                            setTestOutput('');
                            setTestLogs([]);
                          }}
                          className="kora-btn-primary min-h-[42px] px-2.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 shrink-0" />
                          <span>{isTesting ? '닫기' : '테스트'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActiveChat(agent)}
                          className={`min-h-[42px] px-2.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                            isChatActive
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                              : 'kora-btn-glass'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>{isChatActive ? '1:1 연결됨' : '1:1 적용'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActiveWorkshop(agent)}
                          className={`min-h-[42px] px-2.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                            isWorkshopActive
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/35'
                              : 'kora-btn-glass'
                          }`}
                        >
                          <Wand2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{isWorkshopActive ? '공방 연결됨' : '공방 적용'}</span>
                        </button>
                      </div>

                      {isTesting && (
                        <div className="kora-glass-tile rounded-2xl p-3.5 space-y-2.5">
                          <textarea
                            rows={2}
                            value={testInput}
                            onChange={(e) => setTestInput(e.target.value)}
                            placeholder="이 에이전트에게 보낼 테스트 프롬프트를 입력하세요"
                            className="kora-input w-full rounded-xl px-3.5 py-2.5 text-[13px]"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-[var(--kora-text-muted)]">
                              역할 지침 · 활성 스킬 · 선택 도구 반영
                            </span>
                            <button
                              type="button"
                              disabled={testRunning || !testInput.trim()}
                              onClick={() => void handleRunTestAgent(agent)}
                              className="kora-btn-primary min-h-[42px] px-4 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                            >
                              {testRunning ? (
                                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                              ) : (
                                <Play className="w-4 h-4 shrink-0" />
                              )}
                              <span>실행</span>
                            </button>
                          </div>
                          {testLogs.length > 0 && (
                            <div className="text-xs font-mono text-[var(--kora-text-muted)] space-y-0.5">
                              {testLogs.map((l, idx) => (
                                <div key={idx}>{l}</div>
                              ))}
                            </div>
                          )}
                          {testOutput && (
                            <div className="rounded-xl bg-[var(--kora-surface-1)] border border-[var(--kora-border)] p-3 text-[13px] whitespace-pre-wrap leading-relaxed text-[var(--kora-text)]">
                              {testOutput}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: SKILLS ==================== */}
        {activeTab === 'skills' && (
          <div className="space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <p className="text-[13px] text-[var(--kora-text-muted)]">
                스킬 카드를 등록하거나 마크다운 문서를 가져와 원하는 에이전트에 장착할 수 있습니다.
              </p>
              <div className="grid grid-cols-2 gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => skillFileInputRef.current?.click()}
                  className="kora-btn-glass min-h-[42px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <FileUp className="w-4 h-4 shrink-0" />
                  <span>문서 가져오기</span>
                </button>
                <input
                  ref={skillFileInputRef}
                  type="file"
                  accept=".md,.markdown,.txt,text/markdown,text/plain,application/octet-stream,*/*"
                  onChange={(e) => void handleImportSkillMarkdown(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={openNewSkillForm}
                  className="kora-btn-primary min-h-[42px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>새 스킬 등록</span>
                </button>
              </div>
            </div>

            {/* Skill Search & Category Filter Bar */}
            <div className="kora-surface rounded-2xl p-3.5 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--kora-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="skill-search-input"
                  value={skillSearchQuery}
                  onChange={(e) => setSkillSearchQuery(e.target.value)}
                  placeholder="스킬 이름, 설명, 용도 또는 지침 검색"
                  className="kora-input w-full min-h-[44px] pl-10 pr-3.5 rounded-xl text-[13px]"
                />
              </div>
              <div
                role="tablist"
                aria-label="스킬 카테고리 필터"
                className="flex flex-wrap gap-1.5"
              >
                {SKILL_CATEGORIES.map((cat) => {
                  const count =
                    cat === '전체'
                      ? skills.length
                      : skills.filter((s) => resolveSkillCategory(s) === cat).length;
                  const active = skillCategoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSkillCategoryFilter(cat)}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition ${
                        active
                          ? 'kora-btn-primary'
                          : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                      }`}
                    >
                      <span>{cat}</span>
                      <span className="opacity-80 tabular-nums">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {showSkillForm && (
              <section className="kora-surface rounded-[22px] p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-[var(--kora-text)]">
                    {editingSkillId ? '스킬 편집' : '새 스킬 등록'}
                  </h2>
                  <button
                    type="button"
                    aria-label="스킬 폼 닫기"
                    onClick={() => {
                      setShowSkillForm(false);
                      setEditingSkillId(null);
                    }}
                    className="min-w-[42px] min-h-[42px] rounded-xl kora-btn-glass inline-flex items-center justify-center text-[var(--kora-text-secondary)]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">스킬 이름</span>
                    <input
                      type="text"
                      value={skillDraft.name}
                      onChange={(e) => setSkillDraft((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="예: 문체 윤문 스킬"
                      className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">카테고리</span>
                    <select
                      value={skillDraft.category || '사용자 지정'}
                      onChange={(e) => setSkillDraft((prev) => ({ ...prev, category: e.target.value }))}
                      className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                    >
                      {SKILL_CATEGORIES.filter((c) => c !== '전체').map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">작동 시점 · 용도</span>
                    <input
                      type="text"
                      value={skillDraft.trigger}
                      onChange={(e) => setSkillDraft((prev) => ({ ...prev, trigger: e.target.value }))}
                      placeholder="예: 장문 서사 작성 또는 대사 교정 시"
                      className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                    />
                  </label>
                </div>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">한 줄 설명</span>
                  <input
                    type="text"
                    value={skillDraft.description}
                    onChange={(e) => setSkillDraft((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="스킬의 핵심 역할을 1줄로 설명하세요"
                    className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">세부 지침</span>
                  <textarea
                    rows={5}
                    value={skillDraft.instructions}
                    onChange={(e) => setSkillDraft((prev) => ({ ...prev, instructions: e.target.value }))}
                    placeholder="에이전트 프롬프트에 주입할 구체적인 절차와 규칙을 작성하세요"
                    className="kora-input w-full rounded-xl px-3.5 py-2.5 text-[13px] font-mono"
                  />
                </label>

                <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSkillForm(false);
                      setEditingSkillId(null);
                    }}
                    className="kora-btn-glass min-h-[42px] px-4 rounded-xl text-[13px] font-semibold whitespace-nowrap"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSkill()}
                    className="kora-btn-primary min-h-[42px] px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{editingSkillId ? '수정 저장' : '스킬 저장'}</span>
                  </button>
                </div>
              </section>
            )}

            <div className="space-y-2.5">
              {filteredSkills.length === 0 ? (
                <div className="kora-surface rounded-[22px] p-6 text-center text-[13px] text-[var(--kora-text-muted)]">
                  조건과 일치하는 스킬 카드가 없습니다. 검색어나 카테고리를 변경해 보세요.
                </div>
              ) : (
                filteredSkills.map((skill) => {
                  const usedBy = agents.filter((a) => a.skillIds.includes(skill.id));
                  const categoryLabel = resolveSkillCategory(skill);
                  return (
                    <div
                      key={skill.id}
                      data-testid={`skill-card-${skill.id}`}
                      className={`kora-surface rounded-[22px] p-4 space-y-2.5 ${!skill.enabled ? 'opacity-65' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-[15px] font-bold text-[var(--kora-text)]">{skill.name}</h3>
                            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)]">
                              {categoryLabel}
                            </span>
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] tabular-nums">
                              장착 에이전트 {usedBy.length}개
                            </span>
                          </div>
                          {skill.description && (
                            <p className="text-[13px] text-[var(--kora-text-secondary)]">{skill.description}</p>
                          )}
                          {skill.trigger && (
                            <p className="text-xs text-[var(--kora-text-muted)]">용도 · {skill.trigger}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <label className="inline-flex items-center gap-1.5 min-h-[42px] px-3 rounded-xl text-xs font-semibold cursor-pointer bg-[var(--kora-surface-2)] whitespace-nowrap text-[var(--kora-text)]">
                            <input
                              type="checkbox"
                              checked={skill.enabled}
                              onChange={() => void handleToggleSkill(skill)}
                              className="w-4 h-4"
                            />
                            <span>{skill.enabled ? '켜짐' : '꺼짐'}</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => openEditSkillForm(skill)}
                            title="편집"
                            aria-label="편집"
                            className="min-w-[42px] min-h-[42px] rounded-xl inline-flex items-center justify-center kora-btn-glass"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ kind: 'skill', item: skill })}
                            title="삭제"
                            aria-label="삭제"
                            className="min-w-[42px] min-h-[42px] rounded-xl inline-flex items-center justify-center border"
                            style={{
                              backgroundColor: 'var(--kora-danger-soft)',
                              borderColor: 'var(--kora-danger-border)',
                              color: 'var(--kora-danger)',
                            }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {agents.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-xs font-medium text-[var(--kora-text-muted)]">빠른 장착:</span>
                          {agents.map((ag) => {
                            const equipped = ag.skillIds.includes(skill.id);
                            return (
                              <button
                                key={`${skill.id}-${ag.id}`}
                                type="button"
                                onClick={() => void handleToggleSkillOnAgent(ag, skill)}
                                className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition ${
                                  equipped
                                    ? 'kora-btn-tonal'
                                    : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                                }`}
                              >
                                {equipped ? (
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>{ag.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {skill.instructions && (
                        <pre className="rounded-xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)] p-3 text-xs font-mono text-[var(--kora-text-secondary)] whitespace-pre-wrap max-h-28 overflow-y-auto">
                          {skill.instructions}
                        </pre>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 3: EXPLORE (prompts.chat) ==================== */}
        {activeTab === 'explore' && (
          <div className="space-y-3.5">
            <section className="kora-surface rounded-[22px] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-bold text-[var(--kora-text)]">
                    prompts.chat 공개 탐색
                  </h2>
                  <p className="text-xs text-[var(--kora-text-muted)]">
                    공개 프롬프트, 에이전트 스킬, 봇 지침을 검색해 바로 가져옵니다.
                  </p>
                </div>
                {typeof exploreTotal === 'number' && exploreTotal > 0 && (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] tabular-nums whitespace-nowrap">
                    결과 {exploreTotal.toLocaleString()}건
                  </span>
                )}
              </div>

              {/* 3-Kind Filter */}
              <div
                role="tablist"
                aria-label="탐색 종류 선택"
                className="grid grid-cols-3 gap-2"
              >
                {EXPLORE_KINDS.map((entry) => {
                  const active = exploreKind === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`explore-kind-${entry.id}`}
                      onClick={() => handleSelectExploreKind(entry.id)}
                      className={`min-h-[42px] px-3 rounded-xl text-[13px] font-semibold whitespace-nowrap transition ${
                        active ? 'kora-btn-primary' : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                      }`}
                    >
                      {entry.label}
                    </button>
                  );
                })}
              </div>

              {/* Sort Toggle (Popular / Newest) */}
              <div
                role="group"
                aria-label="정렬 기준 선택"
                className="grid grid-cols-2 gap-2"
              >
                {EXPLORE_SORTS.map((opt) => {
                  const active = exploreSort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`explore-sort-${opt.id}`}
                      onClick={() => handleSelectExploreSort(opt.id)}
                      className={`min-h-[42px] px-3 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
                        active ? 'kora-btn-primary' : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                      }`}
                    >
                      {opt.id === 'popular' ? (
                        <Flame className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Search Bar */}
              <form onSubmit={handleExploreSearchSubmit} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-[var(--kora-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    data-testid="explore-search-input"
                    value={exploreQuery}
                    onChange={(e) => setExploreQuery(e.target.value)}
                    placeholder={
                      exploreKind === 'skill'
                        ? '스킬 키워드 검색 예: review, writing, sql'
                        : exploreKind === 'bot'
                          ? '봇 키워드 검색 예: guard, planner, assistant'
                          : '프롬프트 키워드 검색 예: translator, coach, code'
                    }
                    className="kora-input w-full min-h-[44px] pl-10 pr-3.5 rounded-xl text-[13px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={exploreLoading}
                  data-testid="explore-search-submit"
                  className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {exploreLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Search className="w-4 h-4 shrink-0" />
                  )}
                  <span>검색</span>
                </button>
              </form>

              {exploreKind === 'bot' && (
                <div
                  data-testid="explore-bot-limitation-banner"
                  className="rounded-xl border border-[var(--kora-accent-border)] bg-[var(--kora-accent-soft)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--kora-accent-text)] leading-relaxed"
                >
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{BOT_LIMITATION_NOTICE}</span>
                </div>
              )}

              {exploreFallbackNotice && (
                <div
                  data-testid="explore-fallback-banner"
                  className="rounded-xl border border-amber-500/40 bg-amber-500/12 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200"
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{exploreFallbackNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runExploreSearch({ kind: exploreKind, query: exploreQuery, sort: exploreSort })}
                    className="kora-btn-glass min-h-[42px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span>다시 연결</span>
                  </button>
                </div>
              )}
            </section>

            {/* Explore Loading / Error / Empty / Card Grid */}
            {exploreLoading ? (
              <div className="kora-surface rounded-[22px] p-10 flex flex-col items-center justify-center gap-2.5 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--kora-accent-text)]" />
                <p className="text-[13px] font-semibold text-[var(--kora-text)]">
                  prompts.chat {kindLabel(exploreKind)} 목록을 불러오는 중입니다
                </p>
              </div>
            ) : exploreError ? (
              <div
                data-testid="explore-error-state"
                className="kora-surface rounded-[22px] p-6 text-center space-y-3"
              >
                <p className="text-[14px] font-semibold" style={{ color: 'var(--kora-danger)' }}>
                  {exploreError}
                </p>
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => void runExploreSearch({ kind: exploreKind, query: exploreQuery, sort: exploreSort })}
                    className="kora-btn-primary min-h-[42px] px-4 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    <span>다시 시도</span>
                  </button>
                </div>
              </div>
            ) : exploreItems.length === 0 ? (
              <div className="kora-surface rounded-[22px] p-8 text-center space-y-2">
                <p className="text-[15px] font-semibold text-[var(--kora-text)]">검색 결과가 없습니다</p>
                <p className="text-[13px] text-[var(--kora-text-muted)]">
                  영문 키워드로 다시 검색하거나 검색어를 비워 최신 공개 목록을 확인해 보세요.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="explore-card-grid">
                  {exploreItems.map((item) => (
                    <article
                      key={`${item.kind}-${item.id}`}
                      className="kora-surface rounded-[20px] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] whitespace-nowrap">
                            {kindLabel(item.kind)}
                          </span>
                          {item.category && (
                            <span className="text-xs font-medium px-2 py-0.5 rounded-lg bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)] truncate max-w-[160px]">
                              {item.category}
                            </span>
                          )}
                          {item.kind === 'skill' && typeof item.fileCount === 'number' && item.fileCount > 0 && (
                            <span className="text-xs font-medium px-2 py-0.5 rounded-lg bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)] tabular-nums whitespace-nowrap">
                              문서 {item.fileCount}개
                            </span>
                          )}
                          {item.source === 'csv_fallback' && (
                            <span className="text-xs font-medium px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-200 whitespace-nowrap">
                              대체 목록
                            </span>
                          )}
                        </div>

                        <h3 className="text-[15px] font-bold text-[var(--kora-text)] leading-snug line-clamp-2">
                          {item.title}
                        </h3>

                        <p className="text-[13px] text-[var(--kora-text-secondary)] leading-relaxed line-clamp-3">
                          {item.description || item.preview || '상세 미리보기에서 전체 지침을 확인할 수 있습니다.'}
                        </p>

                        {item.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {item.tags.slice(0, 4).map((tag) => (
                              <span
                                key={tag}
                                className="text-xs px-2 py-0.5 rounded-md bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 pt-2 border-t border-[var(--kora-border)]">
                        <div className="flex items-center justify-between gap-2 text-xs text-[var(--kora-text-muted)]">
                          <span className="truncate">{item.author || 'prompts.chat'}</span>
                          {typeof item.votes === 'number' && item.votes > 0 && (
                            <span
                              data-testid="explore-card-votes"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--kora-accent-soft)] border border-[var(--kora-accent-border)] text-[var(--kora-accent-text)] text-xs font-semibold tabular-nums whitespace-nowrap shrink-0"
                            >
                              <ThumbsUp className="w-3 h-3 shrink-0" />
                              <span>추천 {item.votes.toLocaleString()}</span>
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void loadExploreItemDetail(item)}
                          className="kora-btn-tonal w-full min-h-[42px] px-3 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <FileText className="w-4 h-4 shrink-0" />
                          <span>미리보기 · 가져오기</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>

                {exploreNextCursor && (
                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      disabled={exploreLoadingMore}
                      onClick={() =>
                        void runExploreSearch({
                          kind: exploreKind,
                          query: exploreQuery,
                          sort: exploreSort,
                          cursor: exploreNextCursor,
                          append: true,
                        })
                      }
                      className="kora-btn-glass min-h-[42px] px-5 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {exploreLoadingMore && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                      <span>더 불러오기</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* ==================== EXPLORE DETAIL PREVIEW & IMPORT MODAL ==================== */}
      {selectedExploreCard && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={closeExploreDetailModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="상세 미리보기"
            data-testid="explore-detail-modal"
            className="kora-glass-modal w-full max-w-2xl max-h-[90dvh] rounded-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 border-b border-[var(--kora-border)]">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)] whitespace-nowrap">
                    {kindLabel(selectedExploreCard.kind)}
                  </span>
                  {translatedPreview && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-emerald-500/16 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                      한국어 다듬기 적용됨
                    </span>
                  )}
                  {(exploreDetail?.author || selectedExploreCard.author) && (
                    <span className="text-xs text-[var(--kora-text-muted)] truncate">
                      {exploreDetail?.author || selectedExploreCard.author}
                    </span>
                  )}
                </div>
                <h2 className="text-[16px] font-bold text-[var(--kora-text)] leading-snug">
                  {activeDetailTitle}
                </h2>
              </div>
              <button
                type="button"
                aria-label="미리보기 닫기"
                onClick={closeExploreDetailModal}
                className="min-w-[42px] min-h-[42px] rounded-xl kora-btn-glass inline-flex items-center justify-center text-[var(--kora-text-secondary)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {exploreDetailLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--kora-accent-text)]" />
                  <p className="text-[13px] font-semibold text-[var(--kora-text-secondary)]">
                    전체 지침과 참고 문서를 불러오는 중입니다
                  </p>
                </div>
              ) : exploreDetailError ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-[13px] font-semibold" style={{ color: 'var(--kora-danger)' }}>
                    {exploreDetailError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadExploreItemDetail(selectedExploreCard)}
                    className="kora-btn-primary min-h-[42px] px-4 rounded-xl text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    <span>다시 불러오기</span>
                  </button>
                </div>
              ) : exploreDetail ? (
                <>
                  {activeDetailDesc && (
                    <p className="text-[13px] text-[var(--kora-text-secondary)] leading-relaxed">
                      {activeDetailDesc}
                    </p>
                  )}

                  {/* Bot Limitation Badge */}
                  {exploreDetail.kind === 'bot' && (
                    <div
                      data-testid="detail-bot-limitation-badge"
                      className="rounded-xl border border-[var(--kora-accent-border)] bg-[var(--kora-accent-soft)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--kora-accent-text)] leading-relaxed"
                    >
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{exploreDetail.limitationNotice || BOT_LIMITATION_NOTICE}</span>
                    </div>
                  )}

                  {/* Prompt Variables Section */}
                  {exploreDetail.kind === 'prompt' && detectedDetailVariables.length > 0 && (
                    <div
                      data-testid="prompt-variables-panel"
                      className="kora-surface rounded-2xl p-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-[var(--kora-text)] tabular-nums">
                          감지된 변수 {detectedDetailVariables.length}개
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => {
                              setVarKeepTemplate(false);
                              setTranslatedPreview(null);
                            }}
                            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap ${
                              !varKeepTemplate ? 'kora-btn-primary' : 'kora-btn-glass'
                            }`}
                          >
                            변수 값 채우기
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setVarKeepTemplate(true);
                              setTranslatedPreview(null);
                            }}
                            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap ${
                              varKeepTemplate ? 'kora-btn-primary' : 'kora-btn-glass'
                            }`}
                          >
                            템플릿 그대로 유지
                          </button>
                        </div>
                      </div>

                      {!varKeepTemplate && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {detectedDetailVariables.map((spec) => (
                            <label key={spec.name} className="space-y-1 block">
                              <span className="text-xs font-semibold text-[var(--kora-text-secondary)] block truncate">
                                {spec.name}
                              </span>
                              <input
                                type="text"
                                value={varValues[spec.name] || ''}
                                onChange={(e) => {
                                  setVarValues((prev) => ({ ...prev, [spec.name]: e.target.value }));
                                  setTranslatedPreview(null);
                                }}
                                placeholder={
                                  spec.defaultValue
                                    ? `기본값: ${spec.defaultValue}`
                                    : `${spec.rawToken} 값 입력`
                                }
                                className="kora-input w-full min-h-[44px] px-3.5 rounded-xl text-[13px]"
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Skill Attached Reference Files Summary */}
                  {exploreDetail.kind === 'skill' &&
                    Array.isArray(exploreDetail.files) &&
                    exploreDetail.files.length > 0 && (
                      <div className="kora-surface rounded-2xl p-3.5 space-y-2">
                        <div className="text-xs font-bold text-[var(--kora-text)] tabular-nums">
                          포함된 스킬 문서 {exploreDetail.files.length}개 · 병합 저장
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {exploreDetail.files.map((f) => (
                            <span
                              key={f.filename}
                              className="text-xs px-2.5 py-1 rounded-lg bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)] font-mono"
                            >
                              {f.filename}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Bot Routine Checklist Preview */}
                  {exploreDetail.kind === 'bot' &&
                    Array.isArray(exploreDetail.routines) &&
                    exploreDetail.routines.length > 0 && (
                      <div className="kora-surface rounded-2xl p-3.5 space-y-2">
                        <div className="text-xs font-bold text-[var(--kora-text)] tabular-nums">
                          참고 작업 체크리스트 {exploreDetail.routines.length}건
                        </div>
                        <div className="space-y-2">
                          {exploreDetail.routines.map((rt, idx) => (
                            <div
                              key={`${rt.name}-${idx}`}
                              className="rounded-xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)] p-2.5 space-y-1"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--kora-text)]">
                                <span className="px-2 py-0.5 rounded-md bg-[var(--kora-accent-soft)] text-[var(--kora-accent-text)]">
                                  {rt.type === 'schedule'
                                    ? '정기 루틴'
                                    : rt.type === 'event'
                                      ? '이벤트 트리거'
                                      : '참고 작업'}
                                </span>
                                <span>{rt.name}</span>
                                {rt.triggerLabel && (
                                  <span className="text-[var(--kora-text-muted)] font-normal">
                                    · {rt.triggerLabel}
                                  </span>
                                )}
                              </div>
                              {rt.prompt && (
                                <p className="text-xs text-[var(--kora-text-secondary)] leading-relaxed">
                                  {rt.prompt}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Translation Result Banner / Revert */}
                  {translatedPreview && (
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                      <span>
                        한국어 다듬기 완료{translatedPreview.model ? ` · ${translatedPreview.model}` : ''} · 아래 버튼으로 바로 가져올 수 있습니다.
                      </span>
                      <button
                        type="button"
                        onClick={() => setTranslatedPreview(null)}
                        className="kora-btn-glass min-h-[42px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap"
                      >
                        원문 보기
                      </button>
                    </div>
                  )}

                  {translateError && (
                    <div
                      data-testid="explore-translate-error"
                      className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                      style={{
                        backgroundColor: 'var(--kora-danger-soft)',
                        borderColor: 'var(--kora-danger-border)',
                        color: 'var(--kora-danger)',
                      }}
                    >
                      {translateError}
                    </div>
                  )}

                  {/* Full Content Preview */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                      {exploreDetail.kind === 'skill'
                        ? '병합될 스킬 문서 미리보기'
                        : exploreDetail.kind === 'bot'
                          ? '에이전트 시스템 지침 미리보기'
                          : '프롬프트 본문 미리보기'}
                    </div>
                    <pre className="rounded-xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)] p-3.5 text-xs font-mono text-[var(--kora-text)] whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                      {activeDetailBody}
                    </pre>
                  </div>
                </>
              ) : null}
            </div>

            {/* Modal Footer Actions */}
            {exploreDetail && !exploreDetailLoading && !exploreDetailError && (
              <div className="shrink-0 p-4 border-t border-[var(--kora-border)] space-y-2">
                {exploreDetail.kind === 'prompt' ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={importingExplore || translatingDetail}
                        onClick={handleImportExploreAsAgent}
                        className="kora-btn-primary min-h-[44px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <Bot className="w-4 h-4 shrink-0" />
                        <span>에이전트로 가져오기</span>
                      </button>
                      <button
                        type="button"
                        disabled={importingExplore || translatingDetail}
                        onClick={() => void handleImportExploreAsSkill()}
                        className="kora-btn-tonal min-h-[44px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                      >
                        <Sparkles className="w-4 h-4 shrink-0" />
                        <span>스킬로 가져오기</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={translatingDetail || importingExplore}
                      onClick={() => void handleTranslateAndPrepareOrImport()}
                      className="kora-btn-glass w-full min-h-[42px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {translatingDetail ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Languages className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {translatingDetail ? '한국어로 다듬는 중' : '한국어로 다듬어 가져오기'}
                      </span>
                    </button>
                  </>
                ) : exploreDetail.kind === 'skill' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={importingExplore || translatingDetail}
                      onClick={() => void handleImportExploreAsSkill()}
                      className="kora-btn-primary min-h-[44px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {importingExplore ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Sparkles className="w-4 h-4 shrink-0" />
                      )}
                      <span>원문 그대로 스킬로 가져오기</span>
                    </button>
                    <button
                      type="button"
                      disabled={translatingDetail || importingExplore}
                      onClick={() => void handleTranslateAndPrepareOrImport()}
                      className="kora-btn-tonal min-h-[44px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {translatingDetail ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Languages className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {translatingDetail ? '한국어로 다듬는 중' : '한국어로 다듬어 가져오기'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={importingExplore || translatingDetail}
                      onClick={handleImportExploreAsAgent}
                      className="kora-btn-primary min-h-[44px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <Bot className="w-4 h-4 shrink-0" />
                      <span>원문 그대로 에이전트로 가져오기</span>
                    </button>
                    <button
                      type="button"
                      disabled={translatingDetail || importingExplore}
                      onClick={() => void handleTranslateAndPrepareOrImport()}
                      className="kora-btn-tonal min-h-[44px] px-3.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      {translatingDetail ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Languages className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {translatingDetail ? '한국어로 다듬는 중' : '한국어로 다듬어 가져오기'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 2-STEP DELETE CONFIRM MODAL ==================== */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPendingDelete(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="삭제 확인"
            className="kora-glass-modal w-full max-w-sm rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2 className="text-[15px] font-bold text-[var(--kora-text)]">
                {pendingDelete.kind === 'agent' ? '에이전트 삭제 확인' : '스킬 삭제 확인'}
              </h2>
              <p className="text-[13px] text-[var(--kora-text-secondary)] leading-relaxed">
                "{pendingDelete.item.name}" 항목을 삭제하면 되돌릴 수 없습니다. 계속할까요?
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="kora-btn-glass min-h-[42px] px-3 rounded-xl text-[13px] font-semibold whitespace-nowrap"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => void confirmExecuteDelete()}
                className="min-h-[42px] px-3 rounded-xl text-[13px] font-semibold whitespace-nowrap border"
                style={{
                  backgroundColor: 'var(--kora-danger-soft)',
                  borderColor: 'var(--kora-danger-border)',
                  color: 'var(--kora-danger)',
                }}
              >
                삭제하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
