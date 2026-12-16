import { useEffect, useState } from 'react';
import {
  clearArkSeedanceAssetCredential,
  clearArkSeedanceCredential,
  getArkSeedanceCredentialState,
  saveArkSeedanceAssetCredential,
  saveArkSeedanceCredential,
  type ArkSeedanceCredentialState,
} from '../video/custom-video-api';

export const ARK_SEEDANCE_CREDENTIALS_CHANGED_EVENT = 'guang:ark-seedance-credentials-changed';

const EMPTY_CREDENTIAL: ArkSeedanceCredentialState = {
  configured: false,
  keySuffix: '',
  keyFingerprint: '',
  endpoint: 'https://ark.cn-beijing.volces.com/api/v3',
  assetConfigured: false,
  accessKeySuffix: '',
  assetKeyFingerprint: '',
  projectName: 'default',
  assetEndpoint: 'ark.cn-beijing.volcengineapi.com',
};

type SaveState = 'loading' | 'ready' | 'saving' | 'error';

const notifyCredentialChange = (credential: ArkSeedanceCredentialState) => {
  window.dispatchEvent(new CustomEvent(ARK_SEEDANCE_CREDENTIALS_CHANGED_EVENT, { detail: credential }));
};

export default function ArkSeedanceSettingsSection() {
  const [credential, setCredential] = useState<ArkSeedanceCredentialState>(EMPTY_CREDENTIAL);
  const [saveState, setSaveState] = useState<SaveState>('loading');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [accessKeyDraft, setAccessKeyDraft] = useState('');
  const [secretKeyDraft, setSecretKeyDraft] = useState('');
  const [projectNameDraft, setProjectNameDraft] = useState('default');
  const [credentialError, setCredentialError] = useState('');
  const [assetError, setAssetError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    void getArkSeedanceCredentialState()
      .then(state => {
        if (cancelled) return;
        setCredential(state);
        setProjectNameDraft(state.projectName || 'default');
        setSaveState('ready');
      })
      .catch(error => {
        if (cancelled) return;
        setSaveState('error');
        setCredentialError(error instanceof Error ? error.message : String(error));
      });
    return () => { cancelled = true; };
  }, []);

  const applyCredential = (state: ArkSeedanceCredentialState) => {
    setCredential(state);
    setProjectNameDraft(state.projectName || 'default');
    notifyCredentialChange(state);
  };

  const saveSettings = async () => {
    setSaveState('saving');
    setCredentialError('');
    setAssetError('');
    setSuccessMessage('');
    let savingAssetCredential = false;
    try {
      let state = credential;
      if (apiKeyDraft.trim()) state = await saveArkSeedanceCredential(apiKeyDraft);

      const projectChanged = projectNameDraft.trim() !== (credential.projectName || 'default');
      const hasAssetDraft = Boolean(accessKeyDraft.trim() || secretKeyDraft.trim() || projectChanged);
      if (hasAssetDraft) {
        savingAssetCredential = true;
        const hasAccessKey = Boolean(accessKeyDraft.trim());
        const hasSecretKey = Boolean(secretKeyDraft.trim());
        if (hasAccessKey !== hasSecretKey) {
          setAssetError('更新凭据时，Access Key ID 与 Secret Access Key 必须同时填写');
          setSaveState('ready');
          return;
        }
        if ((!credential.assetConfigured && (!hasAccessKey || !hasSecretKey)) || !projectNameDraft.trim()) {
          setAssetError('首次配置时，Access Key ID、Secret Access Key 和 ProjectName 必须完整填写');
          setSaveState('ready');
          return;
        }
        state = await saveArkSeedanceAssetCredential({
          accessKeyId: accessKeyDraft,
          secretAccessKey: secretKeyDraft,
          projectName: projectNameDraft,
        });
      }

      applyCredential(state);
      setApiKeyDraft('');
      setAccessKeyDraft('');
      setSecretKeyDraft('');
      setSaveState('ready');
      setSuccessMessage('字节 Seedance 配置已保存到系统凭据库');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (savingAssetCredential) {
        setAssetError(message);
        setSaveState('ready');
      } else {
        setCredentialError(message);
        setSaveState('error');
      }
    }
  };

  const clearVideoCredential = async () => {
    setSaveState('saving');
    setCredentialError('');
    try {
      const state = await clearArkSeedanceCredential();
      applyCredential(state);
      setApiKeyDraft('');
      setSaveState('ready');
      setSuccessMessage('视频 API Key 已清除');
    } catch (error) {
      setSaveState('error');
      setCredentialError(error instanceof Error ? error.message : String(error));
    }
  };

  const clearAssetCredential = async () => {
    setSaveState('saving');
    setAssetError('');
    try {
      const state = await clearArkSeedanceAssetCredential();
      applyCredential(state);
      setAccessKeyDraft('');
      setSecretKeyDraft('');
      setProjectNameDraft('default');
      setSaveState('ready');
      setSuccessMessage('云端素材凭据已清除');
    } catch (error) {
      setSaveState('ready');
      setAssetError(error instanceof Error ? error.message : String(error));
    }
  };

  const isSaving = saveState === 'saving';

  return (
    <section className="relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-panel border-line border-secondary/25 bg-secondary/5 p-3 shadow-btn sm:p-4">
      <div className="absolute bottom-0 left-0 top-0 w-1.5 bg-secondary opacity-90" />
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pl-2">
        <div>
          <h4 className="flex items-center gap-2 text-xs font-bold tracking-widest text-secondary"><span className="h-2 w-2 rounded-full bg-secondary" />字节 Seedance</h4>
        </div>
        <span className={`rounded-full border px-2.5 py-1 text-[9px] font-bold ${credential.configured ? 'border-green-400/25 bg-green-500/10 text-green-300' : 'border-yellow-400/25 bg-yellow-400/10 text-yellow-300'}`}>
          {saveState === 'loading' ? '读取中' : credential.configured ? '视频任务已配置' : '视频任务待配置'}
        </span>
      </div>

      <div className="ml-2 rounded-btn border-line border-border-line/15 bg-bg-input/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><div className="text-ui-body font-black text-text-main/75">ARK 视频 API Key</div><div className="mt-0.5 text-ui-caption text-text-main/35">{credential.configured ? `••••••••${credential.keySuffix}` : '未配置'}</div></div>
          {credential.configured && <button type="button" onClick={() => void clearVideoCredential()} disabled={isSaving} className="rounded-btn border-line border-red-400/20 px-2.5 py-1.5 text-ui-caption text-red-300 disabled:opacity-40">清除</button>}
        </div>
        <input type="password" value={apiKeyDraft} onChange={event => setApiKeyDraft(event.target.value)} placeholder={credential.configured ? '留空表示不修改，填写新 Key 可替换' : 'ark-...'} autoComplete="new-password" className="mt-2 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-panel/70 px-3 font-mono text-ui-body text-text-main outline-none focus:border-secondary/50" />
        {credentialError && <p className="mt-2 break-words text-ui-caption text-red-300">{credentialError}</p>}
      </div>

      <div className="ml-2 rounded-btn border-line border-secondary/20 bg-secondary/5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><div className="text-ui-body font-black text-text-main/75">真人 / 虚拟人云端素材</div><div className="mt-0.5 text-ui-caption text-text-main/35">{credential.assetConfigured ? `AK ••••••${credential.accessKeySuffix} · ProjectName: ${credential.projectName}` : '未配置；不影响普通视频生成'}</div></div>
          {credential.assetConfigured && <button type="button" onClick={() => void clearAssetCredential()} disabled={isSaving} className="rounded-btn border-line border-red-400/20 px-2.5 py-1.5 text-ui-caption text-red-300 disabled:opacity-40">清除素材凭据</button>}
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label><span className="text-ui-caption font-bold text-text-main/50">Access Key ID</span><input type="password" value={accessKeyDraft} onChange={event => setAccessKeyDraft(event.target.value)} placeholder={credential.assetConfigured ? '留空表示不修改' : 'AKLT...'} autoComplete="new-password" className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-panel/70 px-3 font-mono text-ui-body text-text-main outline-none focus:border-secondary/50" /></label>
          <label><span className="text-ui-caption font-bold text-text-main/50">Secret Access Key</span><input type="password" value={secretKeyDraft} onChange={event => setSecretKeyDraft(event.target.value)} placeholder={credential.assetConfigured ? '留空表示不修改' : '请输入 Secret Access Key'} autoComplete="new-password" className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-panel/70 px-3 font-mono text-ui-body text-text-main outline-none focus:border-secondary/50" /></label>
          <label className="sm:col-span-2"><span className="text-ui-caption font-bold text-text-main/50">ProjectName</span><input value={projectNameDraft} onChange={event => setProjectNameDraft(event.target.value)} placeholder="default" className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-panel/70 px-3 font-mono text-ui-body text-text-main outline-none focus:border-secondary/50" /></label>
        </div>
        {assetError && <p className="mt-2 rounded-btn bg-red-400/10 px-2.5 py-2 text-ui-caption text-red-300">{assetError}</p>}
      </div>

      <div className="ml-2 flex flex-wrap items-center justify-end gap-3">
        {successMessage && <span className="mr-auto text-ui-caption text-green-300">{successMessage}</span>}
        <button type="button" onClick={() => void saveSettings()} disabled={isSaving || saveState === 'loading'} className="min-h-ui-control rounded-btn bg-secondary px-5 text-ui-body font-black text-white disabled:opacity-40">{isSaving ? '保存中…' : '保存字节配置'}</button>
      </div>
    </section>
  );
}
