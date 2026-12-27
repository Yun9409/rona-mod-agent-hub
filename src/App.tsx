import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Download,
  Edit3,
  FileUp,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  RonaAgentsStateSnapshot,
  RonaCustomAgentRecord,
  RonaCustomSkillRecord,
} from './rona-sdk';

type HubTab = 'agents' | 'skills';
type EngineMode = RonaCustomAgentRecord['engineMode'];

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

const ENGINE_LABELS: Record<EngineMode, { label: string; desc: string }> = {
  inherit: {
    label: '현재 메인 모델 따름',
    desc: '설정에서 선택한 외부 API · PC 서버 · 로컬 모델을 그대로 사용',
  },
  aicore: {
    label: 'AI Core · Gemini Nano',
    desc: '온디바이스 실행 및 네이티브 도구 호출',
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

  // Agent form
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [showAgentForm, setShowAgentForm] = useState(false);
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
        if (info?.theme) {
          document.documentElement.classList.toggle('dark', info.theme === 'dark');
        }
      } catch {}
      await refreshState();
    })();
    const unsubTheme = window.rona?.ui?.onThemeChange?.((theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    });
    return () => {
      unsubTheme?.();
    };
  }, [refreshState]);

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
    setAgentDraft(createEmptyAgentDraft());
    setShowAgentForm(true);
  };

  const openEditAgentForm = (agent: RonaCustomAgentRecord) => {
    setEditingAgentId(agent.id);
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

  const handleDeleteAgent = async (agent: RonaCustomAgentRecord) => {
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.deleteAgent(agent.id);
      if (res.state) setSnapshot(res.state);
      if (testingAgentId === agent.id) setTestingAgentId(null);
      setNotice(`"${agent.name}" 에이전트를 삭제했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '에이전트 삭제에 실패했습니다.');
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

  const handleDeleteSkill = async (skill: RonaCustomSkillRecord) => {
    if (!window.rona?.agents) return;
    try {
      const res = await window.rona.agents.deleteSkill(skill.id);
      if (res.state) setSnapshot(res.state);
      setNotice(`"${skill.name}" 스킬을 삭제했습니다.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '스킬 삭제에 실패했습니다.');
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

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 pt-3 pb-20">
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Header Card */}
        <section className="kora-surface rounded-[22px] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, #7C3AED 14%, transparent)',
                  border: '1px solid color-mix(in srgb, #7C3AED 26%, transparent)',
                  color: '#7C3AED',
                }}
              >
                <Bot className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-semibold tracking-tight text-[var(--kora-text)]">
                  에이전트 · 스킬 스튜디오
                </h1>
                <p className="text-xs text-[var(--kora-text-muted)] tabular-nums">
                  에이전트 {agents.length}개 · 활성 스킬 {skills.filter((s) => s.enabled).length}/{skills.length}개
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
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
                className="kora-btn-glass min-h-[38px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>가져오기</span>
              </button>
              <button
                type="button"
                onClick={handleExportBundle}
                className="kora-btn-glass min-h-[38px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>내보내기</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)]">
            <button
              type="button"
              onClick={() => setActiveTab('agents')}
              className={`h-9 rounded-xl text-xs font-semibold transition ${
                activeTab === 'agents' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              에이전트 · {agents.length}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('skills')}
              className={`h-9 rounded-xl text-xs font-semibold transition ${
                activeTab === 'skills' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
              }`}
            >
              스킬 관리 · {skills.length}
            </button>
          </div>

          {notice && (
            <div className="rounded-xl border border-[var(--kora-border-strong)] bg-[var(--kora-accent-soft)] px-3.5 py-2 text-xs text-[var(--kora-accent-text)] flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1">{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs font-medium opacity-75 hover:opacity-100 shrink-0"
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
              <p className="text-xs text-[var(--kora-text-muted)]">
                등록한 에이전트는 바로 테스트하거나 1:1 채팅 · 캐릭터 공방에 적용할 수 있습니다.
              </p>
              <button
                type="button"
                onClick={openNewAgentForm}
                className="kora-btn-primary h-9 w-full sm:w-auto px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>새 에이전트 만들기</span>
              </button>
            </div>

            {/* Preset Templates Strip */}
            <div className="kora-surface rounded-2xl p-3 space-y-2">
              <p className="text-xs font-semibold text-[var(--kora-text-muted)]">프리셋 템플릿 빠른 추가</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {AGENT_PRESET_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.name}
                    type="button"
                    onClick={() => void handleAddTemplate(tpl)}
                    className="kora-glass-tile rounded-xl p-2.5 text-left hover:border-violet-500/60 transition space-y-1"
                  >
                    <div className="text-xs font-semibold flex items-center gap-1.5">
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
              <section className="kora-surface rounded-[22px] p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold">
                    {editingAgentId ? '에이전트 편집' : '새 맞춤 에이전트 등록'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAgentForm(false);
                      setEditingAgentId(null);
                    }}
                    className="p-1.5 rounded-xl text-[var(--kora-text-muted)] hover:bg-black/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold">에이전트 이름</span>
                    <input
                      type="text"
                      value={agentDraft.name}
                      onChange={(e) => setAgentDraft((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="예: 세계관 고증 에이전트"
                      className="kora-input w-full h-10 px-3 rounded-xl text-xs"
                    />
                  </label>

                  <div className="space-y-1">
                    <span className="text-xs font-semibold block">아이콘</span>
                    <div className="flex flex-wrap gap-1.5">
                      {AGENT_ICON_CHOICES.map((ic) => (
                        <button
                          key={ic}
                          type="button"
                          onClick={() => setAgentDraft((prev) => ({ ...prev, icon: ic }))}
                          className={`w-8 h-8 rounded-xl text-base flex items-center justify-center border transition ${
                            agentDraft.icon === ic
                              ? 'border-violet-500 bg-violet-500/20'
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
                  <span className="text-xs font-semibold">설명</span>
                  <input
                    type="text"
                    value={agentDraft.description}
                    onChange={(e) => setAgentDraft((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="에이전트의 목적과 역할을 간단히 적어 주세요"
                    className="kora-input w-full h-10 px-3 rounded-xl text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold">역할 지침 · 시스템 프롬프트</span>
                  <textarea
                    rows={4}
                    value={agentDraft.systemPrompt}
                    onChange={(e) => setAgentDraft((prev) => ({ ...prev, systemPrompt: e.target.value }))}
                    placeholder="에이전트가 따를 행동 원칙, 말투, 출력 형식을 입력하세요"
                    className="kora-input w-full rounded-2xl p-3 text-xs"
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs font-semibold block">사용 모델 · 엔진</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(['inherit', 'aicore', 'local', 'api'] as const).map((mode) => {
                      const active = agentDraft.engineMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setAgentDraft((prev) => ({ ...prev, engineMode: mode }))}
                          className={`p-2.5 rounded-2xl border text-left transition ${
                            active
                              ? 'border-violet-500 bg-violet-500/15'
                              : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                          }`}
                        >
                          <div className="text-xs font-bold">{ENGINE_LABELS[mode].label}</div>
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
                      className="kora-input w-full h-9 px-3 rounded-xl text-xs mt-1.5"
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
                    <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-sky-500" />
                      <span>연결할 도구</span>
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {availableTools.map((tool) => {
                        const checked = agentDraft.toolIds.includes(tool.id);
                        return (
                          <label
                            key={tool.id}
                            className={`rounded-xl border px-2.5 py-2 flex items-start justify-between gap-2 cursor-pointer ${
                              checked
                                ? 'border-sky-500/45 bg-sky-500/10'
                                : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold">{tool.name}</div>
                              <div className="text-xs text-[var(--kora-text-muted)]">{tool.description}</div>
                            </div>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDraftTool(tool.id)}
                              className="w-4 h-4 accent-[#7C3AED] mt-0.5 shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                      <span>
                        연결할 스킬 · 선택 {agentDraft.skillIds.length} / 전체 {skills.length}개
                      </span>
                    </span>
                    {skills.length > 4 && (
                      <div className="relative w-full sm:w-56">
                        <Search className="w-3.5 h-3.5 text-[var(--kora-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={agentSkillSearchQuery}
                          onChange={(e) => setAgentSkillSearchQuery(e.target.value)}
                          placeholder="스킬 검색..."
                          className="kora-input w-full h-9 pl-8 pr-2.5 rounded-xl text-xs"
                        />
                      </div>
                    )}
                  </div>
                  {skills.length === 0 ? (
                    <p className="text-xs text-[var(--kora-text-muted)]">
                      스킬 관리 탭에서 스킬을 추가하면 이곳에서 장착할 수 있습니다.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-0.5">
                      {filteredAgentPickerSkills.map((sk) => {
                        const checked = agentDraft.skillIds.includes(sk.id);
                        const cat = resolveSkillCategory(sk);
                        return (
                          <label
                            key={sk.id}
                            className={`rounded-xl border px-2.5 py-2 flex items-start justify-between gap-2 cursor-pointer ${
                              checked
                                ? 'border-violet-500/45 bg-violet-500/10'
                                : 'border-[var(--kora-border)] bg-[var(--kora-surface-2)]'
                            } ${!sk.enabled ? 'opacity-60' : ''}`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate flex items-center gap-1.5">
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
                              className="w-4 h-4 accent-[#7C3AED] mt-0.5 shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAgentForm(false);
                      setEditingAgentId(null);
                    }}
                    className="kora-btn-glass h-9 px-3.5 rounded-xl text-xs font-semibold"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveAgent()}
                    className="kora-btn-primary h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{editingAgentId ? '수정 저장' : '에이전트 저장'}</span>
                  </button>
                </div>
              </section>
            )}

            {/* Agents List */}
            {agents.length === 0 ? (
              <div className="kora-surface rounded-[22px] p-8 text-center space-y-2">
                <p className="text-sm font-semibold">등록된 에이전트가 없습니다</p>
                <p className="text-xs text-[var(--kora-text-muted)]">
                  프리셋 템플릿을 추가하거나 새 에이전트를 만들어 역할·도구·스킬을 조합해 보세요.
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
                            className="w-10 h-10 rounded-[12px] flex items-center justify-center text-base shrink-0"
                            style={{
                              backgroundColor: 'color-mix(in srgb, #7C3AED 13%, transparent)',
                              border: '1px solid color-mix(in srgb, #7C3AED 24%, transparent)',
                            }}
                          >
                            {agent.icon || <Bot className="w-4 h-4 text-[#7C3AED]" />}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-sm font-semibold">{agent.name}</h3>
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
                              <p className="text-xs text-[var(--kora-text-secondary)]">{agent.description}</p>
                            )}
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {agent.toolIds.map((tid) => (
                                <span
                                  key={tid}
                                  className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-md bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)]"
                                >
                                  <Wrench className="w-3 h-3 shrink-0" />
                                  {toolNameById.get(tid) || tid}
                                </span>
                              ))}
                              {attachedSkills.map((sk) => (
                                <span
                                  key={sk.id}
                                  className={`inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-md ${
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
                            className="w-8 h-8 rounded-xl inline-flex items-center justify-center hover:bg-black/10"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicateAgent(agent)}
                            title="복제"
                            className="w-8 h-8 rounded-xl inline-flex items-center justify-center hover:bg-black/10"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteAgent(agent)}
                            title="삭제"
                            className="w-8 h-8 rounded-xl inline-flex items-center justify-center text-rose-500 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[var(--kora-border)]">
                        <button
                          type="button"
                          onClick={() => {
                            setTestingAgentId(isTesting ? null : agent.id);
                            setTestOutput('');
                            setTestLogs([]);
                          }}
                          className="kora-btn-primary h-9 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <Play className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{isTesting ? '닫기' : '테스트'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActiveChat(agent)}
                          className={`h-9 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                            isChatActive
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                              : 'kora-btn-glass'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{isChatActive ? '1:1 연결됨' : '1:1 적용'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActiveWorkshop(agent)}
                          className={`h-9 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 ${
                            isWorkshopActive
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/35'
                              : 'kora-btn-glass'
                          }`}
                        >
                          <Wand2 className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{isWorkshopActive ? '공방 연결됨' : '공방 적용'}</span>
                        </button>
                      </div>

                      {isTesting && (
                        <div className="kora-glass-tile rounded-2xl p-3 space-y-2.5">
                          <textarea
                            rows={2}
                            value={testInput}
                            onChange={(e) => setTestInput(e.target.value)}
                            placeholder="이 에이전트에게 보낼 테스트 프롬프트를 입력하세요"
                            className="kora-input w-full rounded-xl p-2.5 text-xs"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-[var(--kora-text-muted)]">
                              역할 지침 · 활성 스킬 · 선택 도구 반영
                            </span>
                            <button
                              type="button"
                              disabled={testRunning || !testInput.trim()}
                              onClick={() => void handleRunTestAgent(agent)}
                              className="kora-btn-primary h-8 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {testRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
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
                            <div className="rounded-xl bg-black/5 dark:bg-black/30 p-3 text-xs whitespace-pre-wrap leading-relaxed">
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
              <p className="text-xs text-[var(--kora-text-muted)]">
                스킬 카드를 등록하거나 마크다운 문서를 가져와 원하는 에이전트에 장착할 수 있습니다.
              </p>
              <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => skillFileInputRef.current?.click()}
                  className="kora-btn-glass h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <FileUp className="w-3.5 h-3.5 shrink-0" />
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
                  className="kora-btn-primary h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>새 스킬 등록</span>
                </button>
              </div>
            </div>

            {/* Skill Search & Category Filter Bar */}
            <div className="kora-surface rounded-2xl p-3 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--kora-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="skill-search-input"
                  value={skillSearchQuery}
                  onChange={(e) => setSkillSearchQuery(e.target.value)}
                  placeholder="스킬 이름, 설명, 용도 또는 지침 검색..."
                  className="kora-input w-full min-h-[44px] pl-9 pr-3 rounded-xl text-xs"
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
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition ${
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
                  <h2 className="text-sm font-bold">{editingSkillId ? '스킬 편집' : '새 스킬 등록'}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSkillForm(false);
                      setEditingSkillId(null);
                    }}
                    className="p-1.5 rounded-xl text-[var(--kora-text-muted)] hover:bg-black/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold">스킬 이름</span>
                    <input
                      type="text"
                      value={skillDraft.name}
                      onChange={(e) => setSkillDraft((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="예: 문체 윤문 스킬"
                      className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold">카테고리</span>
                    <select
                      value={skillDraft.category || '사용자 지정'}
                      onChange={(e) => setSkillDraft((prev) => ({ ...prev, category: e.target.value }))}
                      className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                    >
                      {SKILL_CATEGORIES.filter((c) => c !== '전체').map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold">작동 시점 · 용도</span>
                    <input
                      type="text"
                      value={skillDraft.trigger}
                      onChange={(e) => setSkillDraft((prev) => ({ ...prev, trigger: e.target.value }))}
                      placeholder="예: 장문 서사 작성 또는 대사 교정 시"
                      className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                    />
                  </label>
                </div>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold">한 줄 설명</span>
                  <input
                    type="text"
                    value={skillDraft.description}
                    onChange={(e) => setSkillDraft((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="스킬의 핵심 역할을 1줄로 설명하세요"
                    className="kora-input w-full h-10 px-3 rounded-xl text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold">세부 지침</span>
                  <textarea
                    rows={5}
                    value={skillDraft.instructions}
                    onChange={(e) => setSkillDraft((prev) => ({ ...prev, instructions: e.target.value }))}
                    placeholder="에이전트 프롬프트에 주입할 구체적인 절차와 규칙을 작성하세요"
                    className="kora-input w-full rounded-2xl p-3 text-xs font-mono"
                  />
                </label>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowSkillForm(false);
                      setEditingSkillId(null);
                    }}
                    className="kora-btn-glass h-9 px-3.5 rounded-xl text-xs font-semibold"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSkill()}
                    className="kora-btn-primary h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{editingSkillId ? '수정 저장' : '스킬 저장'}</span>
                  </button>
                </div>
              </section>
            )}

            <div className="space-y-2.5">
              {filteredSkills.length === 0 ? (
                <div className="kora-surface rounded-[22px] p-6 text-center text-xs text-[var(--kora-text-muted)]">
                  조건과 일치하는 스킬 카드가 없습니다. 검색어나 카테고리를 변경해 보세요.
                </div>
              ) : filteredSkills.map((skill) => {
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
                          <h3 className="text-sm font-bold">{skill.name}</h3>
                          <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)]">
                            {categoryLabel}
                          </span>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-700 dark:text-violet-300 tabular-nums">
                            장착 에이전트 {usedBy.length}개
                          </span>
                        </div>
                        {skill.description && (
                          <p className="text-xs text-[var(--kora-text-secondary)]">{skill.description}</p>
                        )}
                        {skill.trigger && (
                          <p className="text-xs text-[var(--kora-text-muted)]">용도 · {skill.trigger}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl text-xs font-semibold cursor-pointer bg-[var(--kora-surface-2)] whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={skill.enabled}
                            onChange={() => void handleToggleSkill(skill)}
                            className="w-3.5 h-3.5 accent-[#7C3AED]"
                          />
                          <span>{skill.enabled ? '켜짐' : '꺼짐'}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => openEditSkillForm(skill)}
                          title="편집"
                          className="w-9 h-9 rounded-xl inline-flex items-center justify-center hover:bg-black/10"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSkill(skill)}
                          title="삭제"
                          className="w-9 h-9 rounded-xl inline-flex items-center justify-center text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
                              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition ${
                                equipped
                                  ? 'bg-violet-500/18 text-violet-700 dark:text-violet-300 border border-violet-500/40'
                                  : 'bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)] border border-[var(--kora-border)] hover:border-violet-500/40'
                              }`}
                            >
                              {equipped ? <Check className="w-3 h-3 shrink-0" /> : <Plus className="w-3 h-3 shrink-0" />}
                              <span>{ag.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {skill.instructions && (
                      <pre className="rounded-2xl bg-black/[0.04] dark:bg-black/25 p-2.5 text-xs font-mono text-[var(--kora-text-secondary)] whitespace-pre-wrap max-h-28 overflow-y-auto">
                        {skill.instructions}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
