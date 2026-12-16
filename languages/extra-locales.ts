import type { SupportedLocale, TranslationTree } from './types';

type RegionalWords = {
  language: string;
  appName: string;
  settings?: string;
  theme: string;
  themeCyber: string;
  themeLight: string;
  themeNeo: string;
  themeDark: string;
  open: string;
  delete: string;
  clear: string;
  stop: string;
  retry: string;
  edit: string;
  cancel: string;
  save: string;
  back: string;
  selectAll: string;
  clearAll: string;
  generating: string;
  stopped: string;
  failed: string;
  processing: string;
  unavailable: string;
  completed: string;
  empty: string;
  image: string;
  video: string;
  imageEngine: string;
  aiChat: string;
  aiChatDesc: string;
  retouchTitle: string;
  retouchDesc: string;
  processingMode: string;
  singleTitle: string;
  singleDesc: string;
  batchTitle: string;
  batchDesc: string;
  schedule: string;
  scheduleEnabled: string;
  scheduleSetup: string;
  batchOnly: string;
  countdown: string;
  stats: string;
  total: string;
  done: string;
  pending: string;
  queue: string;
  failedCount: string;
  threads: string;
  smart: string;
  videoEngine: string;
  viral: string;
  viralDesc: string;
  analyzeVideo: string;
  analyzeDesc: string;
  script: string;
  scriptDesc: string;
  generateVideo: string;
  generateVideoDesc: string;
  creativeVideo: string;
  customVideo: string;
  reservedCreative: string;
  reservedCustom: string;
  materialVideo: string;
  materialVideoDesc: string;
  product: string;
  reference: string;
  defaultStyle: string;
  chooseParent: string;
  clickDrop: string;
  loadedStyles: string;
  styleSummary: string;
  reselectParent: string;
  batchPreview: string;
  insert: string;
  importFailed: string;
  retouch: string;
  continueImport: string;
  promptAnalyzing: string;
  promptDone: string;
  promptTitle: string;
  skillHint: string;
  promptWithSkill: string;
  promptFree: string;
  wait: string;
  startRender: string;
  modeTitle: string;
  preview: string;
  logs: string;
  clearPreview: string;
  clearPreviewTitle: string;
  emptyPreview: string;
  dragResize: string;
  error: string;
  imageHint: string;
  noLogs: string;
  logOutput: string;
  closeHint: string;
  localPreviewNotReady: string;
  usage: string;
  unlimited: string;
  bill: string;
  imageModel: string;
  textModel: string;
  videoModel: string;
  count: string;
  single: string;
  concurrent: string;
  switchMode: string;
  aspectRatio: string;
  chooseRatio: string;
  unsupportedRatio: string;
  resolution: string;
  savePath: string;
  chooseFolder: string;
  browserDownload: string;
  openFolder: string;
  freeMode: string;
  preset: string;
  noPreset: string;
  managePrompts: string;
  freeOnly: string;
  customInput: string;
  customPlaceholder: string;
  backToSelect: string;
  smartMode: string;
  fixedMode: string;
  smartTemplates: string;
  fixedTemplates: string;
  current: string;
  skillParams: string;
  selectedCount: string;
  readParams: string;
  fileMode: string;
  aiEdit: string;
  resizeUploadPrompt: string;
  videoReady: string;
  uninstallConfirm: string;
};

const getFixedLibraryWords = (language: string): TranslationTree => {
  const wordsByLanguage: Record<string, Record<string, string>> = {
    '語言': {
      fixedLibraryTitle: '模板庫',
      fixedLibrarySubtitle: '選擇樣圖模板後，填寫參數即可生成相似結構的圖片',
      fixedLibraryPurposeAll: '全部',
      fixedLibraryPurposeMain: '主圖',
      fixedLibraryPurposeAd: '廣告',
      fixedLibraryPurposePoster: '海報',
      fixedLibraryPurposeDetail: '詳情頁',
      fixedLibraryPurposeSet: '套圖',
      fixedLibraryPurposeOther: '其他',
      fixedLibraryProductAll: '全部品類',
      fixedLibraryProductGeneral: '通用',
      fixedLibraryProductApparel: '服裝',
      fixedLibraryProductShoes: '鞋履',
      fixedLibraryEmpty: '目前分類下暫無模板',
      fixedTemplateParams: '模板參數',
      fixedTemplateSelected: '已選擇',
      fixedTemplateRequiredProduct: '上傳產品圖後效果更穩定',
      fixedTemplateSelect: '選擇',
      fixedTemplateSettings: '設定',
      fixedPresetTitle: '{name} 參數設定',
      fixedPresetSubtitle: '儲存常用參數方案，下次選擇模板時可直接複用',
      fixedPresetSelect: '參數方案',
      fixedPresetUseCurrent: '使用目前填寫',
      fixedPresetDefault: '預設',
      fixedPresetName: '方案名稱',
      fixedPresetNamePlaceholder: '例如：夏季女裝方案',
      fixedPresetCurrentDraft: '目前填寫',
      fixedPresetUnnamed: '未命名方案',
      fixedPresetNewName: '新參數方案',
      fixedPresetSave: '儲存方案',
      fixedPresetCreate: '建立方案',
      fixedPresetSaveAs: '另存為',
      fixedPresetSetDefault: '設為預設',
      fixedPresetApply: '套用到模板',
    },
    '言語': {
      fixedLibraryTitle: 'テンプレートライブラリ',
      fixedLibrarySubtitle: 'サンプルを選び、パラメータを入力して近い構成の画像を生成します',
      fixedLibraryPurposeAll: 'すべて',
      fixedLibraryPurposeMain: 'メイン',
      fixedLibraryPurposeAd: '広告',
      fixedLibraryPurposePoster: 'ポスター',
      fixedLibraryPurposeDetail: '詳細ページ',
      fixedLibraryPurposeSet: 'セット',
      fixedLibraryPurposeOther: 'その他',
      fixedLibraryProductAll: '全カテゴリ',
      fixedLibraryProductGeneral: '汎用',
      fixedLibraryProductApparel: 'アパレル',
      fixedLibraryProductShoes: '靴',
      fixedLibraryEmpty: 'このカテゴリにはテンプレートがありません',
      fixedTemplateParams: 'テンプレート設定',
      fixedTemplateSelected: '選択中',
      fixedTemplateRequiredProduct: '商品画像をアップロードすると安定します',
      fixedTemplateSelect: '選択',
      fixedTemplateSettings: '設定',
      fixedPresetTitle: '{name} 設定',
      fixedPresetSubtitle: 'よく使う設定を保存し、次回すぐ再利用できます',
      fixedPresetSelect: '設定プリセット',
      fixedPresetUseCurrent: '現在の値を使う',
      fixedPresetDefault: '既定',
      fixedPresetName: 'プリセット名',
      fixedPresetNamePlaceholder: '例：夏物アパレル設定',
      fixedPresetCurrentDraft: '現在の値',
      fixedPresetUnnamed: '無題プリセット',
      fixedPresetNewName: '新しい設定',
      fixedPresetSave: '保存',
      fixedPresetCreate: '作成',
      fixedPresetSaveAs: '別名保存',
      fixedPresetSetDefault: '既定にする',
      fixedPresetApply: 'テンプレートに適用',
    },
    '언어': {
      fixedLibraryTitle: '템플릿 라이브러리',
      fixedLibrarySubtitle: '샘플 템플릿을 고르고 값을 입력해 비슷한 구조의 이미지를 만듭니다',
      fixedLibraryPurposeAll: '전체',
      fixedLibraryPurposeMain: '메인',
      fixedLibraryPurposeAd: '광고',
      fixedLibraryPurposePoster: '포스터',
      fixedLibraryPurposeDetail: '상세페이지',
      fixedLibraryPurposeSet: '세트',
      fixedLibraryPurposeOther: '기타',
      fixedLibraryProductAll: '전체 카테고리',
      fixedLibraryProductGeneral: '공통',
      fixedLibraryProductApparel: '의류',
      fixedLibraryProductShoes: '신발',
      fixedLibraryEmpty: '이 분류에는 템플릿이 없습니다',
      fixedTemplateParams: '템플릿 매개변수',
      fixedTemplateSelected: '선택됨',
      fixedTemplateRequiredProduct: '상품 이미지를 업로드하면 더 안정적입니다',
      fixedTemplateSelect: '선택',
      fixedTemplateSettings: '설정',
      fixedPresetTitle: '{name} 설정',
      fixedPresetSubtitle: '자주 쓰는 매개변수 프리셋을 저장하고 다음에 바로 재사용합니다',
      fixedPresetSelect: '매개변수 프리셋',
      fixedPresetUseCurrent: '현재 값 사용',
      fixedPresetDefault: '기본',
      fixedPresetName: '프리셋 이름',
      fixedPresetNamePlaceholder: '예: 여름 의류 프리셋',
      fixedPresetCurrentDraft: '현재 값',
      fixedPresetUnnamed: '이름 없는 프리셋',
      fixedPresetNewName: '새 매개변수 프리셋',
      fixedPresetSave: '프리셋 저장',
      fixedPresetCreate: '프리셋 만들기',
      fixedPresetSaveAs: '다른 이름 저장',
      fixedPresetSetDefault: '기본값 설정',
      fixedPresetApply: '템플릿에 적용',
    },
    'Bahasa': {
      fixedLibraryTitle: 'Pustaka Template',
      fixedLibrarySubtitle: 'Pilih contoh template, isi parameter, lalu buat gambar dengan struktur serupa',
      fixedLibraryPurposeAll: 'Semua',
      fixedLibraryPurposeMain: 'Utama',
      fixedLibraryPurposeAd: 'Iklan',
      fixedLibraryPurposePoster: 'Poster',
      fixedLibraryPurposeDetail: 'Halaman detail',
      fixedLibraryPurposeSet: 'Set gambar',
      fixedLibraryPurposeOther: 'Lainnya',
      fixedLibraryProductAll: 'Semua kategori',
      fixedLibraryProductGeneral: 'Umum',
      fixedLibraryProductApparel: 'Pakaian',
      fixedLibraryProductShoes: 'Sepatu',
      fixedLibraryEmpty: 'Belum ada template di kategori ini',
      fixedTemplateParams: 'Parameter Template',
      fixedTemplateSelected: 'Dipilih',
      fixedTemplateRequiredProduct: 'Lebih stabil setelah unggah gambar produk',
      fixedTemplateSelect: 'Pilih',
      fixedTemplateSettings: 'Atur',
      fixedPresetTitle: 'Pengaturan {name}',
      fixedPresetSubtitle: 'Simpan preset parameter agar bisa dipakai ulang saat memilih template',
      fixedPresetSelect: 'Preset parameter',
      fixedPresetUseCurrent: 'Pakai nilai saat ini',
      fixedPresetDefault: 'Default',
      fixedPresetName: 'Nama preset',
      fixedPresetNamePlaceholder: 'Contoh: Preset pakaian musim panas',
      fixedPresetCurrentDraft: 'Nilai saat ini',
      fixedPresetUnnamed: 'Preset tanpa nama',
      fixedPresetNewName: 'Preset parameter baru',
      fixedPresetSave: 'Simpan preset',
      fixedPresetCreate: 'Buat preset',
      fixedPresetSaveAs: 'Simpan sebagai',
      fixedPresetSetDefault: 'Jadikan default',
      fixedPresetApply: 'Terapkan ke template',
    },
    'Ngôn ngữ': {
      fixedLibraryTitle: 'Thư viện mẫu',
      fixedLibrarySubtitle: 'Chọn mẫu minh họa, nhập tham số và tạo ảnh có cấu trúc tương tự',
      fixedLibraryPurposeAll: 'Tất cả',
      fixedLibraryPurposeMain: 'Ảnh chính',
      fixedLibraryPurposeAd: 'Quảng cáo',
      fixedLibraryPurposePoster: 'Poster',
      fixedLibraryPurposeDetail: 'Trang chi tiết',
      fixedLibraryPurposeSet: 'Bộ ảnh',
      fixedLibraryPurposeOther: 'Khác',
      fixedLibraryProductAll: 'Tất cả ngành',
      fixedLibraryProductGeneral: 'Chung',
      fixedLibraryProductApparel: 'Thời trang',
      fixedLibraryProductShoes: 'Giày dép',
      fixedLibraryEmpty: 'Chưa có mẫu trong mục này',
      fixedTemplateParams: 'Tham số mẫu',
      fixedTemplateSelected: 'Đã chọn',
      fixedTemplateRequiredProduct: 'Ổn định hơn sau khi tải ảnh sản phẩm',
      fixedTemplateSelect: 'Chọn',
      fixedTemplateSettings: 'Cài đặt',
      fixedPresetTitle: 'Cài đặt {name}',
      fixedPresetSubtitle: 'Lưu bộ tham số thường dùng để tái sử dụng khi chọn mẫu',
      fixedPresetSelect: 'Bộ tham số',
      fixedPresetUseCurrent: 'Dùng giá trị hiện tại',
      fixedPresetDefault: 'Mặc định',
      fixedPresetName: 'Tên bộ',
      fixedPresetNamePlaceholder: 'Ví dụ: Bộ thời trang mùa hè',
      fixedPresetCurrentDraft: 'Giá trị hiện tại',
      fixedPresetUnnamed: 'Bộ chưa đặt tên',
      fixedPresetNewName: 'Bộ tham số mới',
      fixedPresetSave: 'Lưu bộ',
      fixedPresetCreate: 'Tạo bộ',
      fixedPresetSaveAs: 'Lưu thành',
      fixedPresetSetDefault: 'Đặt mặc định',
      fixedPresetApply: 'Áp dụng vào mẫu',
    },
    'ภาษา': {
      fixedLibraryTitle: 'คลังเทมเพลต',
      fixedLibrarySubtitle: 'เลือกตัวอย่าง กรอกพารามิเตอร์ แล้วสร้างภาพโครงสร้างใกล้เคียง',
      fixedLibraryPurposeAll: 'ทั้งหมด',
      fixedLibraryPurposeMain: 'ภาพหลัก',
      fixedLibraryPurposeAd: 'โฆษณา',
      fixedLibraryPurposePoster: 'โปสเตอร์',
      fixedLibraryPurposeDetail: 'หน้ารายละเอียด',
      fixedLibraryPurposeSet: 'ชุดภาพ',
      fixedLibraryPurposeOther: 'อื่นๆ',
      fixedLibraryProductAll: 'ทุกหมวด',
      fixedLibraryProductGeneral: 'ทั่วไป',
      fixedLibraryProductApparel: 'เสื้อผ้า',
      fixedLibraryProductShoes: 'รองเท้า',
      fixedLibraryEmpty: 'ยังไม่มีเทมเพลตในหมวดนี้',
      fixedTemplateParams: 'พารามิเตอร์เทมเพลต',
      fixedTemplateSelected: 'เลือกแล้ว',
      fixedTemplateRequiredProduct: 'เสถียรกว่าเมื่ออัปโหลดรูปสินค้า',
      fixedTemplateSelect: 'เลือก',
      fixedTemplateSettings: 'ตั้งค่า',
      fixedPresetTitle: 'ตั้งค่า {name}',
      fixedPresetSubtitle: 'บันทึกชุดพารามิเตอร์เพื่อใช้ซ้ำตอนเลือกเทมเพลต',
      fixedPresetSelect: 'ชุดพารามิเตอร์',
      fixedPresetUseCurrent: 'ใช้ค่าปัจจุบัน',
      fixedPresetDefault: 'ค่าเริ่มต้น',
      fixedPresetName: 'ชื่อชุด',
      fixedPresetNamePlaceholder: 'เช่น ชุดเสื้อผ้าฤดูร้อน',
      fixedPresetCurrentDraft: 'ค่าปัจจุบัน',
      fixedPresetUnnamed: 'ชุดไม่มีชื่อ',
      fixedPresetNewName: 'ชุดพารามิเตอร์ใหม่',
      fixedPresetSave: 'บันทึกชุด',
      fixedPresetCreate: 'สร้างชุด',
      fixedPresetSaveAs: 'บันทึกเป็น',
      fixedPresetSetDefault: 'ตั้งเป็นค่าเริ่มต้น',
      fixedPresetApply: 'ใช้กับเทมเพลต',
    },
  };

  return wordsByLanguage[language] || {};
};

const buildCatalog = (w: RegionalWords): TranslationTree => ({
  common: {
    language: { label: w.language },
    theme: {
      label: w.theme,
      options: {
        cyberpunk: w.themeCyber,
        appleGlass: w.themeLight,
        neoBrutalism: w.themeNeo,
        retroTerminal: w.themeDark,
      },
    },
    app: { name: w.appName },
    actions: {
      open: w.open,
      delete: w.delete,
      clear: w.clear,
      stop: w.stop,
      retry: w.retry,
      edit: w.edit,
      cancel: w.cancel,
      save: w.save,
      back: w.back,
      selectAll: w.selectAll,
      clearAll: w.clearAll,
    },
    status: {
      generating: w.generating,
      stopped: w.stopped,
      failed: w.failed,
      processing: w.processing,
      unavailableRetouch: w.unavailable,
      completed: w.completed,
      empty: w.empty,
    },
  },
  sidebar: {
    logTitle: w.logs,
    settingsTitle: w.settings || w.theme,
    tabs: { image: w.image, video: w.video },
    imageEngine: w.imageEngine,
    chat: { title: w.aiChat, desc: w.aiChatDesc },
    retouch: { title: w.retouchTitle, desc: w.retouchDesc },
    processingMode: w.processingMode,
    uploadMode: {
      singleTitle: w.singleTitle,
      singleDesc: w.singleDesc,
      batchTitle: w.batchTitle,
      batchDesc: w.batchDesc,
    },
    schedule: {
      title: w.schedule,
      enabled: w.scheduleEnabled,
      setup: w.scheduleSetup,
      batchOnly: w.batchOnly,
      countdown: w.countdown,
    },
    stats: {
      title: w.stats,
      total: w.total,
      completed: w.done,
      pending: w.pending,
      queued: w.queue,
      failed: w.failedCount,
      thread: w.threads,
      smart: w.smart,
      threadUnit: `{count} ${w.threads}`,
    },
    videoEngine: w.videoEngine,
    viralVideo: {
      title: w.viral,
      desc: w.viralDesc,
      analyze: w.analyzeVideo,
      analyzeDesc: w.analyzeDesc,
      script: w.script,
      scriptDesc: w.scriptDesc,
      generate: w.generateVideo,
      generateDesc: w.generateVideoDesc,
      creative: w.creativeVideo,
      creativeDesc: w.reservedCreative,
      custom: 'JD-Seedance',
      customDesc: 'Seedance via JD Cloud',
      arkSeedance: 'ByteDance Seedance',
      arkSeedanceDesc: 'Seedance 2.0 via Volcengine Ark',
      replication: 'Video Replication',
      replicationDesc: 'Gemini analysis, product replacement, and Seedance generation',
      material: w.materialVideo,
      materialDesc: w.materialVideoDesc,
    },
    theme: w.theme,
  },
  video: {
    arkSeedance: {
      title: 'ByteDance Seedance', badge: 'Seedance 2.0', subtitle: 'Uses the fixed Volcengine Ark endpoint; the key stays in the system credential vault.',
      loadingConfig: 'Loading configuration', configured: 'ARK configured', needKey: 'API key required', apiKey: 'ARK API Key', edit: 'Edit', clear: 'Clear', settings: 'Settings',
      keyPlaceholder: 'Enter your Volcengine Ark API Key', keyReplacePlaceholder: 'Leave blank to keep the current key', saving: 'Saving…', secureSave: 'Save securely', cancel: 'Cancel', enterKey: 'Enter an ARK API Key', saveSettings: 'Save settings', fixedEndpoint: 'Fixed API endpoint',
      settingsTitle: 'ByteDance Seedance settings', settingsDesc: 'The API key stays in the system credential vault; Asset IDs are isolated by an anonymous key fingerprint.',
      relayTitle: 'OSS asset relay', checkRelay: 'Check connection', relayChecking: 'Checking…', relayReady: 'OSS available', relayFailed: 'OSS unavailable',
      assetIds: 'Trusted Seedance cloud assets', assetIdsDesc: 'Register Asset IDs returned by Volcengine and assign their real media type. The cloud button stays disabled when none are configured.', assetNamePlaceholder: 'Asset name (optional)', addAssetId: 'Add', invalidAssetId: 'Asset ID must start with asset-.', duplicateAssetId: 'This Asset ID already exists.', keyRequiredForAssets: 'Configure an ARK API Key before saving cloud assets.', noCloudAssets: 'No Asset IDs registered',
      model: 'Generation model', modelDefault: 'Seedance 2.0', modelCustom: 'Custom endpoint ID (ep-xxxx)', modelPlaceholder: 'Select or enter a Model ID / Endpoint ID', modelRequired: 'Enter a generation model name.',
      referenceTitle: 'Reference assets', referenceDesc: 'Mix images, video, and audio; use asset numbers in the prompt.', addAsset: 'Add local assets', assetHint: 'Files are uploaded to OSS and public-read verified; 50MB maximum per file', remove: 'Remove ',
      cloudAssets: 'Cloud assets', cloudDisabled: 'Register Asset IDs in Settings first', cloudTitle: 'Trusted Seedance cloud assets', cloudDesc: 'Add a registered Asset ID to references or add and mention it in the prompt.', cloudReady: 'Cloud asset', addReference: 'Add reference', mentionPrompt: 'Add & mention', alreadyAdded: 'Added',
      uploading: 'Uploading', ready: 'Public URL verified', failed: 'Upload failed', retry: 'Retry upload', unsupportedFile: 'Unsupported OSS file types were skipped.', fileTooLarge: 'Empty files or files over 50MB were skipped.', removeReferenced: '{alias} is referenced in the prompt. Remove the mention before removing this asset.',
      promptTitle: 'Scene and asset instructions', promptDesc: 'Use @Image1, @Video1, and @Audio1 to define asset relationships.', promptPlaceholder: 'Example: Keep the camera movement from @Video1 and replace the product with @Image1 while preserving the original pacing.',
      currentModel: 'Current model', notSet: 'Not set', characters: 'characters', parameters: 'Generation parameters', parametersDesc: 'Enter any model name; web search is sent as tools.web_search and watermark stays off.',
      ratio: 'Aspect ratio', duration: 'Duration', adaptive: 'Adaptive', seconds5: '5 seconds', customDuration: 'Custom', durationInvalid: 'Duration must be an integer from 1 to 300 seconds.', durationCompatibility: 'Durations over 15 seconds are submitted as entered, but support depends on the custom model. Any provider rejection is shown in the task center.', generateAudio: 'Generate audio', webSearch: 'Web search tool', watermarkDisabled: 'Watermark is off by default',
      taskCenter: 'ByteDance task center', taskDesc: 'Tasks persist and poll continuously; nonterminal jobs resume after restart.', outputDir: 'Video output folder', outputDirEmpty: 'Not selected; required before creating a task', chooseFolder: 'Choose folder', openFolder: 'Open folder', savePathRequired: 'Choose a video output folder before creating a task.', savingVideo: 'Video generated; saving automatically…', savedTo: 'Saved to:', saveFailed: 'Video generated, but automatic saving failed', retrySave: 'Retry save', emptyTask: 'No ByteDance tasks', emptyTaskDesc: 'Queued, running, completed, and result videos appear here after creation.',
      createTask: 'Create ByteDance Seedance task', submitting: 'Creating task…', realTaskNotice: 'Creating a task calls the real Volcengine Ark API and may incur charges.', uiOnly: 'UI, key, Asset IDs, and OSS relay are ready; no paid generation request is sent yet.',
      promptOrAssetRequired: 'Prompt and reference assets cannot both be empty.', assetsNotReady: 'Some reference assets are not uploaded or public-read verified.', assetLimitError: 'Reference limits are 9 images, 3 videos, and 3 audio files.', invalidMentions: 'The prompt contains missing asset references: {mentions}', successWithoutUrl: 'The provider reported success without a result URL; polling will continue.', providerFailed: 'The provider reported task failure.', keyMismatchPaused: 'This task belongs to a different API key. Polling resumes when that key is restored.', noPrompt: 'No text prompt', openVideo: 'Open generated video',
      taskStatus: { queued: 'Queued', running: 'Generating', retrying: 'Retrying query', success: 'Completed', failed: 'Failed' },
      mode: { text: 'Text to video', reference: 'Multi-asset reference', edit: 'Video editing' },
      kind: { image: 'Image', video: 'Video', audio: 'Audio' },
    },
  },
  upload: {
    product: w.product,
    reference: w.reference,
    defaultStyle: w.defaultStyle,
    styleCount: '{count}',
    count: '{count}/{max}',
    selectParentFolder: w.chooseParent,
    clickOrDrop: w.clickDrop,
    loadedStyleSummary: w.loadedStyles,
    styleImageSummary: w.styleSummary,
    completed: w.completed,
    failed: 'Failed',
    showSuccess: 'Success',
    showFailed: 'Failed',
    retryFailed: 'Retry Failed',
    moveFailed: 'Move Failed',
    useParameterFile: 'params.txt',
    useReferenceFolder: 'Reference folder',
    parameterFileBadge: 'Params',
    referenceFolderBadge: 'Ref {count}',
    batchParamTxt: 'params.txt',
    batchFixed: 'Fixed',
    batchReferenceFolder: 'Folder',
    reselectParentFolder: w.reselectParent,
    batchPreviewSummary: w.batchPreview,
    insertToken: w.insert,
    processing: w.processing,
    processFailed: w.importFailed,
    retouch: w.retouch,
    retouchingImport: w.processing,
    unavailableRetouch: w.unavailable,
    continueImport: w.continueImport,
  },
  prompt: {
    analyzing: w.promptAnalyzing,
    done: w.promptDone,
    analysisResultHidden: 'Final prompt is hidden after analysis.',
    title: w.promptTitle,
    skillHint: w.skillHint,
    placeholderWithSkill: w.promptWithSkill,
    placeholderFree: w.promptFree,
    wait: w.wait,
    generate: w.startRender,
    continueGenerating: w.startRender,
    stopGenerating: w.stop,
    characterCount: '{count}',
    batchSettingsButton: 'Batch settings',
    batchSettingsTitle: 'Batch settings',
    batchSettingsSubtitle: 'Choose style files or fixed inputs for batch tasks.',
    batchSettingsClose: w.completed,
    batchStyleSummary: '{count} styles',
    batchPromptParamSummary: 'Prompt: params.txt ({count})',
    batchPromptFixedSummary: 'Prompt: fixed',
    batchReferenceFolderSummary: 'Refs: folders ({count})',
    batchReferenceFixedSummary: 'Refs: fixed ({count})',
    batchPromptSourceTitle: 'Prompt source',
    batchPromptParamTitle: 'Style params.txt',
    batchPromptParamDesc: 'Use prompt box plus each style params.txt. Detected {count}.',
    batchPromptFixedTitle: 'Fixed prompt',
    batchPromptFixedDesc: 'Ignore style params.txt and use the prompt box for every style.',
    batchReferenceSourceTitle: 'Reference source',
    batchReferenceFolderTitle: 'Style reference folder',
    batchReferenceFolderDesc: 'Use each style reference folder first. Detected {count}.',
    batchReferenceFixedTitle: 'Fixed references',
    batchReferenceFixedDesc: 'Use uploaded reference images for every style. Current: {count}.',
  },
  preview: {
    modeTitle: w.modeTitle,
    imagesTab: w.preview,
    logsTab: w.logs,
    clearImages: w.clearPreview,
    clearImagesTitle: w.clearPreviewTitle,
    emptyTitle: w.emptyPreview,
    dragResizeTitle: w.dragResize,
    error: w.error,
    retouch: w.retouch,
    product: w.product,
    reference: w.reference,
    imageHint: w.imageHint,
    noLogs: w.noLogs,
    logOutput: w.logOutput,
    closeHint: w.closeHint,
    localPreviewNotReady: w.localPreviewNotReady,
  },
  rightPanel: {
    usage: { label: w.usage, unlimited: w.unlimited, bill: w.bill },
    imageModel: w.imageModel,
    textModel: w.textModel,
    videoModel: w.videoModel,
    count: w.count,
    modes: { single: w.single, concurrent: w.concurrent, switchTitle: w.switchMode },
    aspectRatio: w.aspectRatio,
    chooseRatio: w.chooseRatio,
    unsupportedRatio: w.unsupportedRatio,
    resolution: w.resolution,
    savePath: {
      label: w.savePath,
      selectPlaceholder: w.chooseFolder,
      browserPlaceholder: w.browserDownload,
      chooseFolder: w.chooseFolder,
      openFolder: w.openFolder,
      open: w.open,
    },
  },
  skills: {
    freeMode: w.freeMode,
    applyPresetTitle: w.preset,
    presetPlaceholder: w.preset,
    emptyPreset: w.noPreset,
    managePrompts: w.managePrompts,
    freeModeOnly: w.freeOnly,
    customInputOption: w.customInput,
    customInputPlaceholder: w.customPlaceholder,
    backToSelect: w.backToSelect,
    smartMode: w.smartMode,
    fixedMode: w.fixedMode,
    smartModeTitle: w.smartTemplates,
    fixedModeTitle: w.fixedTemplates,
    smartTemplates: w.smartTemplates,
    current: w.current,
    fixedTemplates: w.fixedTemplates,
    ...getFixedLibraryWords(w.language),
    skillParams: w.skillParams,
    selectedCount: w.selectedCount,
    readParamsFile: w.readParams,
    fileModePlaceholder: w.fileMode,
    aiEdit: w.aiEdit,
  },
  app: {
    resizeUploadPrompt: w.resizeUploadPrompt,
    videoReady: w.videoReady,
    uninstallSkillConfirm: w.uninstallConfirm,
  },
});

export const extraCatalogs: Partial<Record<SupportedLocale, TranslationTree>> = {
  'zh-TW': buildCatalog({
    language: '語言', appName: '语策Agent', settings: '設定', theme: '主題', themeCyber: '賽博', themeLight: '亮色', themeNeo: '撞色', themeDark: '暗色',
    open: '開啟', delete: '刪除', clear: '清空', stop: '停止', retry: '重新生成', edit: '編輯', cancel: '取消', save: '儲存', back: '返回', selectAll: '全選', clearAll: '清空',
    generating: '生成中', stopped: '已停止', failed: '生成失敗', processing: '匯入中', unavailable: '不可精修', completed: '已完成', empty: '暫無',
    image: '圖片', video: '影片', imageEngine: '圖片引擎', aiChat: 'AI 對話', aiChatDesc: '圖片生成與提示詞諮詢', retouchTitle: '精修圖片', retouchDesc: '智慧美化與增強',
    processingMode: '處理模式', singleTitle: '單次處理', singleDesc: '適合單組產品圖生成', batchTitle: '批次處理', batchDesc: '按資料夾批次跑款式',
    schedule: '定時任務', scheduleEnabled: '已啟用，到點自動啟動渲染', scheduleSetup: '設定定時批次執行', batchOnly: '僅批次模式可用', countdown: '距離自動執行',
    stats: '任務統計', total: '任務總數', done: '已完成', pending: '未完成', queue: '等待區', failedCount: '失敗數量', threads: '執行緒', smart: '智慧',
    videoEngine: '影片引擎', viral: '爆款拆解', viralDesc: '拆解、腳本、生成完整鏈路', analyzeVideo: '影片拆解', analyzeDesc: '匯入與片段分析', script: '腳本生成', scriptDesc: '復刻結構生成腳本', generateVideo: '影片生成', generateVideoDesc: '分鏡與影片佇列', creativeVideo: '創意影片', customVideo: '自訂影片', reservedCreative: '預留，後續接入創意生成', reservedCustom: '預留，後續接入自訂流程', materialVideo: '影片素材生成', materialVideoDesc: '使用 HappyHorse 自動模式生成素材',
    product: '產品圖', reference: '參考圖', defaultStyle: '預設款式', chooseParent: '點擊選擇父資料夾', clickDrop: '點擊或拖曳上傳', loadedStyles: '已讀取 {count} 個款式資料夾，每款最多上傳 {limit} 張產品圖', styleSummary: '產品圖 {count} 張', reselectParent: '重新選擇父資料夾', batchPreview: '批次模式已載入 {count} 張圖片，僅預覽前 {visibleCount} 張', insert: '插入 @{token}', importFailed: '處理失敗', retouch: '圖片精修', continueImport: '繼續匯入',
    promptAnalyzing: 'AI 正在分析圖片與提示詞...', promptDone: 'AI 分析完成', promptTitle: '>> 提示詞輸入', skillHint: '（技能將自動優化）', promptWithSkill: '輸入核心需求，技能將自動補充專業細節...', promptFree: '輸入詳細生成指令，描述想要的畫面...', wait: '請稍候', startRender: '啟動渲染引擎',
    modeTitle: '選擇生成模式', preview: '預覽圖', logs: '生成日誌', clearPreview: '清空預覽圖', clearPreviewTitle: '清空目前預覽歷史', emptyPreview: '圖片預覽大盤區 - 待命', dragResize: '拖曳調整上下區域高度', error: '錯誤：{code}', imageHint: '單擊放大，可拖到產品/參考圖', noLogs: '暫無生成日誌', logOutput: '生成日誌輸出', closeHint: '按 ESC / 點擊外部關閉', localPreviewNotReady: '本地圖片預覽地址尚未完成轉換',
    usage: '用量', unlimited: '無限', bill: '帳單', imageModel: '圖片模型', textModel: '文字模型', videoModel: '影片模型', count: '生成數量', single: '單次', concurrent: '並發', switchMode: '切換到{mode}生成', aspectRatio: '圖片比例', chooseRatio: '選擇 {ratio}', unsupportedRatio: '{model} 暫不支援 {ratio}', resolution: '解析度', savePath: '儲存路徑', chooseFolder: '選擇儲存資料夾...', browserDownload: '瀏覽器預設下載', openFolder: '開啟目前儲存資料夾',
    freeMode: '✍️ 自由模式', preset: '📋 選擇預設提示詞', noPreset: '暫無，點右側 ⚙ 新增', managePrompts: '管理自訂提示詞', freeOnly: '僅自由模式可用', customInput: '✏️ 自訂輸入', customPlaceholder: '輸入自訂內容...', backToSelect: '返回下拉選擇', smartMode: '智慧生成', fixedMode: '固定生成', smartTemplates: '智慧生成模板', fixedTemplates: '固定生成模板', current: '目前：{name}', skillParams: '⚙ 技能參數', selectedCount: '已選 {count} 項，生成 {count} 張', readParams: '📂 讀取輸入目錄：參數.txt', fileMode: '已啟用檔案讀取模式，將從每個產品目錄的 參數.txt 讀取', aiEdit: '用 AI 編輯此技能', resizeUploadPrompt: '調整上傳區和提示詞輸入區高度', videoReady: '影片序列生成就緒', uninstallConfirm: '確認解除安裝此技能？',
  }),
  'ja-JP': buildCatalog({
    language: '言語', appName: '语策Agent', settings: '設定', theme: 'テーマ', themeCyber: 'サイバー', themeLight: 'ライト', themeNeo: 'ネオ', themeDark: 'ダーク',
    open: '開く', delete: '削除', clear: 'クリア', stop: '停止', retry: '再生成', edit: '編集', cancel: 'キャンセル', save: '保存', back: '戻る', selectAll: 'すべて選択', clearAll: 'クリア',
    generating: '生成中', stopped: '停止済み', failed: '失敗', processing: 'インポート中', unavailable: '利用不可', completed: '完了', empty: 'なし',
    image: '画像', video: '動画', imageEngine: '画像エンジン', aiChat: 'AIチャット', aiChatDesc: '画像生成とプロンプト相談', retouchTitle: '画像レタッチ', retouchDesc: 'AI補正と強化',
    processingMode: '処理モード', singleTitle: '単発処理', singleDesc: '1組の商品画像に最適', batchTitle: '一括処理', batchDesc: 'フォルダー単位でスタイル実行',
    schedule: 'スケジュール', scheduleEnabled: '有効、自動実行します', scheduleSetup: '一括実行を予約', batchOnly: '一括モードのみ', countdown: '自動実行まで',
    stats: 'タスク統計', total: '合計', done: '完了', pending: '未完了', queue: '待機', failedCount: '失敗数', threads: 'スレッド', smart: 'スマート',
    videoEngine: '動画エンジン', viral: 'バズ動画分析', viralDesc: '分析、脚本、生成を一体化', analyzeVideo: '動画分析', analyzeDesc: 'インポートとクリップ分析', script: '脚本生成', scriptDesc: '構成を再現して脚本化', generateVideo: '動画生成', generateVideoDesc: '絵コンテと動画キュー', creativeVideo: 'クリエイティブ動画', customVideo: 'カスタム動画', reservedCreative: '今後のクリエイティブ生成用', reservedCustom: '今後のカスタム処理用', materialVideo: '動画素材生成', materialVideoDesc: 'HappyHorseの自動モードで素材を生成',
    product: '商品画像', reference: '参考画像', defaultStyle: 'デフォルト', chooseParent: '親フォルダーを選択', clickDrop: 'クリックまたはドラッグでアップロード', loadedStyles: '{count} 個のスタイルフォルダーを読み込みました。各スタイル最大 {limit} 枚', styleSummary: '商品画像 {count} 枚', reselectParent: '親フォルダーを再選択', batchPreview: '一括モードで {count} 枚を読み込み、先頭 {visibleCount} 枚を表示', insert: '@{token} を挿入', importFailed: '処理失敗', retouch: 'レタッチ', continueImport: 'さらに追加',
    promptAnalyzing: 'AI が画像とプロンプトを分析中...', promptDone: 'AI 分析完了', promptTitle: '>> プロンプト', skillHint: '（スキルが自動最適化）', promptWithSkill: '要件を入力すると、スキルが詳細を補完します...', promptFree: '生成したい画像を詳しく説明してください...', wait: 'お待ちください', startRender: 'レンダー開始',
    modeTitle: '生成モード', preview: 'プレビュー', logs: 'ログ', clearPreview: 'プレビューをクリア', clearPreviewTitle: '現在のプレビュー履歴を消去', emptyPreview: '画像プレビュー待機中', dragResize: '上下領域をドラッグで調整', error: 'エラー: {code}', imageHint: 'クリックで拡大、商品/参考へドラッグ可', noLogs: '生成ログなし', logOutput: '生成ログ出力', closeHint: 'ESC / 外側クリックで閉じる', localPreviewNotReady: 'ローカル画像プレビューURLが未準備です',
    usage: '使用量', unlimited: '無制限', bill: '請求', imageModel: '画像モデル', textModel: 'テキストモデル', videoModel: '動画モデル', count: '生成数', single: '単発', concurrent: '並列', switchMode: '{mode}生成へ切替', aspectRatio: '画像比率', chooseRatio: '{ratio} を選択', unsupportedRatio: '{model} は {ratio} に未対応', resolution: '解像度', savePath: '保存先', chooseFolder: '保存フォルダーを選択...', browserDownload: 'ブラウザー既定のダウンロード', openFolder: '現在の保存フォルダーを開く',
    freeMode: '✍️ 自由モード', preset: '📋 プリセットプロンプトを選択', noPreset: 'なし。右の ⚙ で追加', managePrompts: 'カスタムプロンプト管理', freeOnly: '自由モードのみ', customInput: '✏️ カスタム入力', customPlaceholder: 'カスタム内容を入力...', backToSelect: '選択に戻る', smartMode: 'スマート', fixedMode: '固定', smartTemplates: 'スマートテンプレート', fixedTemplates: '固定テンプレート', current: '現在: {name}', skillParams: '⚙ スキル設定', selectedCount: '{count} 件選択 → {count} 枚生成', readParams: '📂 入力フォルダーの params.txt を読む', fileMode: 'ファイル読取モード有効。各商品フォルダーの params.txt を読みます', aiEdit: 'AIでこのスキルを編集', resizeUploadPrompt: 'アップロード領域とプロンプト領域の高さを調整', videoReady: '動画シーケンス準備完了', uninstallConfirm: 'このスキルをアンインストールしますか？',
  }),
  'ko-KR': buildCatalog({
    language: '언어', appName: '语策Agent', settings: '설정', theme: '테마', themeCyber: '사이버', themeLight: '라이트', themeNeo: '네오', themeDark: '다크',
    open: '열기', delete: '삭제', clear: '지우기', stop: '중지', retry: '다시 생성', edit: '편집', cancel: '취소', save: '저장', back: '뒤로', selectAll: '전체 선택', clearAll: '지우기',
    generating: '생성 중', stopped: '중지됨', failed: '실패', processing: '가져오는 중', unavailable: '사용 불가', completed: '완료', empty: '없음',
    image: '이미지', video: '비디오', imageEngine: '이미지 엔진', aiChat: 'AI 채팅', aiChatDesc: '이미지 생성 및 프롬프트 상담', retouchTitle: '이미지 보정', retouchDesc: 'AI 보정 및 향상',
    processingMode: '처리 모드', singleTitle: '단일 처리', singleDesc: '한 상품 세트 생성', batchTitle: '일괄 처리', batchDesc: '폴더별 스타일 실행',
    schedule: '예약 작업', scheduleEnabled: '활성화됨, 지정 시간에 자동 렌더링', scheduleSetup: '일괄 실행 예약', batchOnly: '일괄 모드 전용', countdown: '자동 실행까지',
    stats: '작업 통계', total: '전체', done: '완료', pending: '대기', queue: '대기열', failedCount: '실패', threads: '스레드', smart: '스마트',
    videoEngine: '비디오 엔진', viral: '인기 영상 분석', viralDesc: '분석, 스크립트, 생성 흐름', analyzeVideo: '영상 분석', analyzeDesc: '가져오기 및 클립 분석', script: '스크립트 생성', scriptDesc: '구조를 복제해 스크립트 생성', generateVideo: '비디오 생성', generateVideoDesc: '스토리보드와 비디오 대기열', creativeVideo: '크리에이티브 비디오', customVideo: '사용자 비디오', reservedCreative: '추후 크리에이티브 생성 연결', reservedCustom: '추후 사용자 흐름 연결', materialVideo: '비디오 소재 생성', materialVideoDesc: 'HappyHorse 자동 모드로 소재 생성',
    product: '제품 이미지', reference: '참고 이미지', defaultStyle: '기본 스타일', chooseParent: '상위 폴더 선택', clickDrop: '클릭하거나 드래그하여 업로드', loadedStyles: '{count}개 스타일 폴더를 불러왔습니다. 스타일당 최대 {limit}장', styleSummary: '제품 이미지 {count}장', reselectParent: '상위 폴더 다시 선택', batchPreview: '일괄 모드에서 {count}장을 불러왔고 처음 {visibleCount}장만 미리보기', insert: '@{token} 삽입', importFailed: '처리 실패', retouch: '이미지 보정', continueImport: '계속 가져오기',
    promptAnalyzing: 'AI가 이미지와 프롬프트를 분석 중...', promptDone: 'AI 분석 완료', promptTitle: '>> 프롬프트', skillHint: '스킬이 자동 최적화합니다', promptWithSkill: '핵심 요구를 입력하면 스킬이 세부 내용을 보완합니다...', promptFree: '원하는 이미지를 자세히 설명하세요...', wait: '잠시 기다려 주세요', startRender: '렌더링 시작',
    modeTitle: '생성 모드', preview: '미리보기', logs: '로그', clearPreview: '미리보기 지우기', clearPreviewTitle: '현재 미리보기 기록 지우기', emptyPreview: '이미지 미리보기 대기 중', dragResize: '드래그하여 영역 높이 조정', error: '오류: {code}', imageHint: '클릭 확대, 제품/참고로 드래그 가능', noLogs: '생성 로그 없음', logOutput: '생성 로그 출력', closeHint: 'ESC 또는 바깥 클릭으로 닫기', localPreviewNotReady: '로컬 미리보기 URL이 아직 준비되지 않았습니다',
    usage: '사용량', unlimited: '무제한', bill: '청구서', imageModel: '이미지 모델', textModel: '텍스트 모델', videoModel: '비디오 모델', count: '생성 수량', single: '단일', concurrent: '동시', switchMode: '{mode} 생성으로 전환', aspectRatio: '이미지 비율', chooseRatio: '{ratio} 선택', unsupportedRatio: '{model}은 {ratio}을 지원하지 않습니다', resolution: '해상도', savePath: '저장 경로', chooseFolder: '저장 폴더 선택...', browserDownload: '브라우저 기본 다운로드', openFolder: '현재 저장 폴더 열기',
    freeMode: '✍️ 자유 모드', preset: '📋 프리셋 프롬프트 선택', noPreset: '없음, 오른쪽 ⚙에서 추가', managePrompts: '사용자 프롬프트 관리', freeOnly: '자유 모드 전용', customInput: '✏️ 사용자 입력', customPlaceholder: '사용자 내용을 입력...', backToSelect: '선택으로 돌아가기', smartMode: '스마트', fixedMode: '고정', smartTemplates: '스마트 템플릿', fixedTemplates: '고정 템플릿', current: '현재: {name}', skillParams: '⚙ 스킬 매개변수', selectedCount: '{count}개 선택 → {count}장 생성', readParams: '📂 입력 폴더의 params.txt 읽기', fileMode: '파일 읽기 모드가 켜졌습니다. 각 제품 폴더의 params.txt를 읽습니다', aiEdit: 'AI로 이 스킬 편집', resizeUploadPrompt: '업로드 영역과 프롬프트 영역 높이 조정', videoReady: '비디오 시퀀스 준비 완료', uninstallConfirm: '이 스킬을 제거하시겠습니까?',
  }),
  'es-ES': buildCatalog({
    language: 'Idioma', appName: '语策Agent', settings: 'Ajustes', theme: 'Tema', themeCyber: 'Ciber', themeLight: 'Claro', themeNeo: 'Neo', themeDark: 'Oscuro',
    open: 'Abrir', delete: 'Eliminar', clear: 'Limpiar', stop: 'Detener', retry: 'Regenerar', edit: 'Editar', cancel: 'Cancelar', save: 'Guardar', back: 'Volver', selectAll: 'Seleccionar todo', clearAll: 'Limpiar',
    generating: 'Generando', stopped: 'Detenido', failed: 'Error', processing: 'Importando', unavailable: 'No disponible', completed: 'Completado', empty: 'Sin datos',
    image: 'Imagen', video: 'Video', imageEngine: 'Motor de imágenes', aiChat: 'Chat IA', aiChatDesc: 'Generación de imágenes y prompts', retouchTitle: 'Retocar imagen', retouchDesc: 'Mejora y retoque con IA',
    processingMode: 'Modo de proceso', singleTitle: 'Individual', singleDesc: 'Generar un set de producto', batchTitle: 'Lote', batchDesc: 'Ejecutar estilos por carpetas',
    schedule: 'Programación', scheduleEnabled: 'Activa, inicia render al tiempo', scheduleSetup: 'Programar lote', batchOnly: 'Solo modo lote', countdown: 'Inicio automático en',
    stats: 'Estadísticas', total: 'Total', done: 'Hecho', pending: 'Pendiente', queue: 'Cola', failedCount: 'Fallos', threads: 'Hilos', smart: 'Inteligente',
    videoEngine: 'Motor de video', viral: 'Análisis viral', viralDesc: 'Analizar, guionizar y generar', analyzeVideo: 'Analizar video', analyzeDesc: 'Importar y analizar clips', script: 'Guion', scriptDesc: 'Crear guion con la misma estructura', generateVideo: 'Generar video', generateVideoDesc: 'Storyboard y cola de video', creativeVideo: 'Video creativo', customVideo: 'Video personalizado', reservedCreative: 'Reservado para generación creativa', reservedCustom: 'Reservado para flujo personalizado', materialVideo: 'Generar material de video', materialVideoDesc: 'Genera con el modo automático de HappyHorse',
    product: 'Imagen producto', reference: 'Imagen referencia', defaultStyle: 'Estilo predeterminado', chooseParent: 'Elegir carpeta principal', clickDrop: 'Haz clic o arrastra archivos', loadedStyles: '{count} carpetas cargadas, hasta {limit} imágenes por estilo', styleSummary: '{count} imágenes', reselectParent: 'Elegir carpeta otra vez', batchPreview: '{count} imágenes cargadas, vista de las primeras {visibleCount}', insert: 'Insertar @{token}', importFailed: 'Error al procesar', retouch: 'Retocar', continueImport: 'Añadir más',
    promptAnalyzing: 'La IA analiza imágenes y prompt...', promptDone: 'Análisis IA completado', promptTitle: '>> Prompt', skillHint: 'la skill optimiza automáticamente', promptWithSkill: 'Escribe el requisito principal; la skill completará detalles...', promptFree: 'Describe con detalle la imagen que quieres...', wait: 'Espera', startRender: 'Iniciar render',
    modeTitle: 'Modo de generación', preview: 'Vista previa', logs: 'Registros', clearPreview: 'Limpiar vista', clearPreviewTitle: 'Limpiar historial de vistas', emptyPreview: 'Área de vista previa en espera', dragResize: 'Arrastra para ajustar áreas', error: 'Error: {code}', imageHint: 'Clic para ampliar; arrastra a producto/referencia', noLogs: 'Sin registros', logOutput: 'Salida de registros', closeHint: 'ESC o clic fuera para cerrar', localPreviewNotReady: 'La URL local de vista previa aún no está lista',
    usage: 'Uso', unlimited: 'Ilimitado', bill: 'Factura', imageModel: 'Modelo imagen', textModel: 'Modelo texto', videoModel: 'Modelo video', count: 'Cantidad', single: 'Único', concurrent: 'Concurrente', switchMode: 'Cambiar a generación {mode}', aspectRatio: 'Proporción', chooseRatio: 'Elegir {ratio}', unsupportedRatio: '{model} no admite {ratio}', resolution: 'Resolución', savePath: 'Ruta de guardado', chooseFolder: 'Elegir carpeta...', browserDownload: 'Descarga predeterminada del navegador', openFolder: 'Abrir carpeta actual',
    freeMode: '✍️ Modo libre', preset: '📋 Elegir prompt predefinido', noPreset: 'Ninguno, añade con ⚙', managePrompts: 'Gestionar prompts', freeOnly: 'Solo modo libre', customInput: '✏️ Entrada personalizada', customPlaceholder: 'Escribe contenido...', backToSelect: 'Volver a opciones', smartMode: 'Inteligente', fixedMode: 'Fijo', smartTemplates: 'Plantillas inteligentes', fixedTemplates: 'Plantillas fijas', current: 'Actual: {name}', skillParams: '⚙ Parámetros', selectedCount: '{count} seleccionados → {count} imágenes', readParams: '📂 Leer params.txt de la carpeta', fileMode: 'Modo archivo activo. Lee params.txt en cada carpeta de producto', aiEdit: 'Editar esta skill con IA', resizeUploadPrompt: 'Ajustar altura de carga y prompt', videoReady: 'Secuencia de video lista', uninstallConfirm: '¿Desinstalar esta skill?',
  }),
  'fr-FR': buildCatalog({
    language: 'Langue', appName: '语策Agent', settings: 'Réglages', theme: 'Thème', themeCyber: 'Cyber', themeLight: 'Clair', themeNeo: 'Néo', themeDark: 'Sombre',
    open: 'Ouvrir', delete: 'Supprimer', clear: 'Effacer', stop: 'Arrêter', retry: 'Regénérer', edit: 'Modifier', cancel: 'Annuler', save: 'Enregistrer', back: 'Retour', selectAll: 'Tout sélectionner', clearAll: 'Effacer',
    generating: 'Génération', stopped: 'Arrêté', failed: 'Échec', processing: 'Importation', unavailable: 'Indisponible', completed: 'Terminé', empty: 'Aucun',
    image: 'Image', video: 'Vidéo', imageEngine: 'Moteur image', aiChat: 'Chat IA', aiChatDesc: 'Génération image et conseils de prompt', retouchTitle: 'Retouche image', retouchDesc: 'Amélioration et retouche IA',
    processingMode: 'Mode de traitement', singleTitle: 'Unique', singleDesc: 'Générer un set produit', batchTitle: 'Lot', batchDesc: 'Exécuter les styles par dossiers',
    schedule: 'Planification', scheduleEnabled: 'Activé, rendu automatique à l’heure', scheduleSetup: 'Planifier le lot', batchOnly: 'Mode lot uniquement', countdown: 'Démarrage dans',
    stats: 'Statistiques', total: 'Total', done: 'Terminé', pending: 'En attente', queue: 'File', failedCount: 'Échecs', threads: 'Fils', smart: 'Intelligent',
    videoEngine: 'Moteur vidéo', viral: 'Analyse virale', viralDesc: 'Analyser, écrire et générer', analyzeVideo: 'Analyser vidéo', analyzeDesc: 'Importer et analyser les clips', script: 'Script', scriptDesc: 'Créer un script de remake', generateVideo: 'Générer vidéo', generateVideoDesc: 'Storyboard et file vidéo', creativeVideo: 'Vidéo créative', customVideo: 'Vidéo personnalisée', reservedCreative: 'Réservé à la génération créative', reservedCustom: 'Réservé au flux personnalisé', materialVideo: 'Générer des ressources vidéo', materialVideoDesc: 'Générer avec le mode automatique HappyHorse',
    product: 'Image produit', reference: 'Image référence', defaultStyle: 'Style par défaut', chooseParent: 'Choisir dossier parent', clickDrop: 'Cliquer ou déposer des fichiers', loadedStyles: '{count} dossiers chargés, jusqu’à {limit} images par style', styleSummary: '{count} images produit', reselectParent: 'Rechoisir dossier parent', batchPreview: '{count} images chargées, aperçu des {visibleCount} premières', insert: 'Insérer @{token}', importFailed: 'Traitement échoué', retouch: 'Retoucher', continueImport: 'Ajouter encore',
    promptAnalyzing: 'IA analyse les images et le prompt...', promptDone: 'Analyse IA terminée', promptTitle: '>> Prompt', skillHint: 'la compétence optimise automatiquement', promptWithSkill: 'Saisis le besoin principal; la compétence complète les détails...', promptFree: 'Décris précisément l’image souhaitée...', wait: 'Patientez', startRender: 'Lancer le rendu',
    modeTitle: 'Mode génération', preview: 'Aperçu', logs: 'Journaux', clearPreview: 'Effacer aperçu', clearPreviewTitle: 'Effacer l’historique des aperçus', emptyPreview: 'Zone d’aperçu en attente', dragResize: 'Glisser pour redimensionner', error: 'Erreur : {code}', imageHint: 'Cliquer pour agrandir; glisser vers produit/référence', noLogs: 'Aucun journal', logOutput: 'Sortie des journaux', closeHint: 'ESC ou clic extérieur pour fermer', localPreviewNotReady: 'URL locale d’aperçu pas encore prête',
    usage: 'Usage', unlimited: 'Illimité', bill: 'Facture', imageModel: 'Modèle image', textModel: 'Modèle texte', videoModel: 'Modèle vidéo', count: 'Nombre', single: 'Unique', concurrent: 'Concurrent', switchMode: 'Passer en génération {mode}', aspectRatio: 'Ratio image', chooseRatio: 'Choisir {ratio}', unsupportedRatio: '{model} ne prend pas {ratio}', resolution: 'Résolution', savePath: 'Chemin', chooseFolder: 'Choisir dossier...', browserDownload: 'Téléchargement navigateur', openFolder: 'Ouvrir dossier actuel',
    freeMode: '✍️ Mode libre', preset: '📋 Choisir un prompt', noPreset: 'Aucun, ajoute avec ⚙', managePrompts: 'Gérer les prompts', freeOnly: 'Mode libre uniquement', customInput: '✏️ Saisie personnalisée', customPlaceholder: 'Saisir le contenu...', backToSelect: 'Retour aux choix', smartMode: 'Intelligent', fixedMode: 'Fixe', smartTemplates: 'Modèles intelligents', fixedTemplates: 'Modèles fixes', current: 'Actuel : {name}', skillParams: '⚙ Paramètres', selectedCount: '{count} sélectionnés → {count} images', readParams: '📂 Lire params.txt du dossier', fileMode: 'Mode fichier actif. Lit params.txt dans chaque dossier produit', aiEdit: 'Modifier cette compétence avec IA', resizeUploadPrompt: 'Ajuster les zones import et prompt', videoReady: 'Séquence vidéo prête', uninstallConfirm: 'Désinstaller cette compétence ?',
  }),
  'de-DE': buildCatalog({
    language: 'Sprache', appName: '语策Agent', settings: 'Einstellungen', theme: 'Design', themeCyber: 'Cyber', themeLight: 'Hell', themeNeo: 'Neo', themeDark: 'Dunkel',
    open: 'Öffnen', delete: 'Löschen', clear: 'Leeren', stop: 'Stoppen', retry: 'Neu erzeugen', edit: 'Bearbeiten', cancel: 'Abbrechen', save: 'Speichern', back: 'Zurück', selectAll: 'Alle wählen', clearAll: 'Leeren',
    generating: 'Erzeugt', stopped: 'Gestoppt', failed: 'Fehler', processing: 'Importiert', unavailable: 'Nicht verfügbar', completed: 'Fertig', empty: 'Keine',
    image: 'Bild', video: 'Video', imageEngine: 'Bild-Engine', aiChat: 'KI-Chat', aiChatDesc: 'Bildgenerierung und Prompt-Beratung', retouchTitle: 'Bildretusche', retouchDesc: 'KI-Verbesserung und Retusche',
    processingMode: 'Verarbeitung', singleTitle: 'Einzeln', singleDesc: 'Ein Produktset erzeugen', batchTitle: 'Stapel', batchDesc: 'Stile aus Ordnern ausführen',
    schedule: 'Zeitplan', scheduleEnabled: 'Aktiv, startet automatisch', scheduleSetup: 'Stapel planen', batchOnly: 'Nur Stapelmodus', countdown: 'Automatischer Start in',
    stats: 'Statistik', total: 'Gesamt', done: 'Fertig', pending: 'Offen', queue: 'Warteschlange', failedCount: 'Fehler', threads: 'Threads', smart: 'Smart',
    videoEngine: 'Video-Engine', viral: 'Trend-Analyse', viralDesc: 'Analysieren, skripten, erzeugen', analyzeVideo: 'Video analysieren', analyzeDesc: 'Import und Clipanalyse', script: 'Skript', scriptDesc: 'Remake-Skript aus Struktur', generateVideo: 'Video erzeugen', generateVideoDesc: 'Storyboard und Videowarteschlange', creativeVideo: 'Kreativvideo', customVideo: 'Eigenes Video', reservedCreative: 'Für kreative Generierung reserviert', reservedCustom: 'Für eigenen Ablauf reserviert', materialVideo: 'Videomaterial erzeugen', materialVideoDesc: 'Mit dem HappyHorse-Automatikmodus erzeugen',
    product: 'Produktbild', reference: 'Referenzbild', defaultStyle: 'Standardstil', chooseParent: 'Hauptordner wählen', clickDrop: 'Klicken oder Dateien ablegen', loadedStyles: '{count} Stilordner geladen, bis {limit} Bilder je Stil', styleSummary: '{count} Produktbilder', reselectParent: 'Hauptordner erneut wählen', batchPreview: '{count} Bilder im Stapel geladen, Vorschau der ersten {visibleCount}', insert: '@{token} einfügen', importFailed: 'Verarbeitung fehlgeschlagen', retouch: 'Retuschieren', continueImport: 'Mehr hinzufügen',
    promptAnalyzing: 'KI analysiert Bilder und Prompt...', promptDone: 'KI-Analyse fertig', promptTitle: '>> Prompt', skillHint: 'Skill optimiert automatisch', promptWithSkill: 'Kernanforderung eingeben; der Skill ergänzt Details...', promptFree: 'Beschreibe das gewünschte Bild genau...', wait: 'Bitte warten', startRender: 'Rendern starten',
    modeTitle: 'Generierungsmodus', preview: 'Vorschau', logs: 'Protokolle', clearPreview: 'Vorschau leeren', clearPreviewTitle: 'Aktuellen Vorschauverlauf leeren', emptyPreview: 'Bildvorschau bereit', dragResize: 'Bereichshöhe ziehen', error: 'Fehler: {code}', imageHint: 'Klicken zum Zoomen; zu Produkt/Referenz ziehen', noLogs: 'Keine Protokolle', logOutput: 'Generierungsprotokoll', closeHint: 'ESC oder außen klicken zum Schließen', localPreviewNotReady: 'Lokale Vorschau-URL ist noch nicht bereit',
    usage: 'Nutzung', unlimited: 'Unbegrenzt', bill: 'Rechnung', imageModel: 'Bildmodell', textModel: 'Textmodell', videoModel: 'Videomodell', count: 'Anzahl', single: 'Einzeln', concurrent: 'Parallel', switchMode: 'Zu {mode} wechseln', aspectRatio: 'Seitenverhältnis', chooseRatio: '{ratio} wählen', unsupportedRatio: '{model} unterstützt {ratio} nicht', resolution: 'Auflösung', savePath: 'Speicherpfad', chooseFolder: 'Ordner wählen...', browserDownload: 'Browser-Standarddownload', openFolder: 'Aktuellen Ordner öffnen',
    freeMode: '✍️ Freier Modus', preset: '📋 Prompt-Vorlage wählen', noPreset: 'Keine, mit ⚙ hinzufügen', managePrompts: 'Prompts verwalten', freeOnly: 'Nur freier Modus', customInput: '✏️ Eigene Eingabe', customPlaceholder: 'Inhalt eingeben...', backToSelect: 'Zur Auswahl zurück', smartMode: 'Smart', fixedMode: 'Fest', smartTemplates: 'Smart-Vorlagen', fixedTemplates: 'Feste Vorlagen', current: 'Aktuell: {name}', skillParams: '⚙ Skill-Parameter', selectedCount: '{count} gewählt → {count} Bilder', readParams: '📂 params.txt aus Eingabeordner lesen', fileMode: 'Dateimodus aktiv. Liest params.txt aus jedem Produktordner', aiEdit: 'Skill mit KI bearbeiten', resizeUploadPrompt: 'Upload- und Promptbereich anpassen', videoReady: 'Videosequenz bereit', uninstallConfirm: 'Diesen Skill deinstallieren?',
  }),
  'pt-BR': buildCatalog({
    language: 'Idioma', appName: '语策Agent', settings: 'Configurações', theme: 'Tema', themeCyber: 'Cyber', themeLight: 'Claro', themeNeo: 'Neo', themeDark: 'Escuro',
    open: 'Abrir', delete: 'Excluir', clear: 'Limpar', stop: 'Parar', retry: 'Gerar de novo', edit: 'Editar', cancel: 'Cancelar', save: 'Salvar', back: 'Voltar', selectAll: 'Selecionar tudo', clearAll: 'Limpar',
    generating: 'Gerando', stopped: 'Parado', failed: 'Falhou', processing: 'Importando', unavailable: 'Indisponível', completed: 'Concluído', empty: 'Nenhum',
    image: 'Imagem', video: 'Vídeo', imageEngine: 'Motor de imagens', aiChat: 'Chat IA', aiChatDesc: 'Geração de imagem e prompts', retouchTitle: 'Retocar imagem', retouchDesc: 'Melhoria e retoque com IA',
    processingMode: 'Modo de processo', singleTitle: 'Único', singleDesc: 'Gerar um conjunto de produto', batchTitle: 'Lote', batchDesc: 'Executar estilos por pastas',
    schedule: 'Agendamento', scheduleEnabled: 'Ativo, inicia render no horário', scheduleSetup: 'Agendar lote', batchOnly: 'Somente modo lote', countdown: 'Início automático em',
    stats: 'Estatísticas', total: 'Total', done: 'Concluído', pending: 'Pendente', queue: 'Fila', failedCount: 'Falhas', threads: 'Threads', smart: 'Inteligente',
    videoEngine: 'Motor de vídeo', viral: 'Análise viral', viralDesc: 'Analisar, roteirizar e gerar', analyzeVideo: 'Analisar vídeo', analyzeDesc: 'Importar e analisar clipes', script: 'Roteiro', scriptDesc: 'Criar roteiro com a mesma estrutura', generateVideo: 'Gerar vídeo', generateVideoDesc: 'Storyboard e fila de vídeo', creativeVideo: 'Vídeo criativo', customVideo: 'Vídeo personalizado', reservedCreative: 'Reservado para geração criativa', reservedCustom: 'Reservado para fluxo personalizado', materialVideo: 'Gerar material de vídeo', materialVideoDesc: 'Gere com o modo automático do HappyHorse',
    product: 'Imagem produto', reference: 'Imagem referência', defaultStyle: 'Estilo padrão', chooseParent: 'Escolher pasta principal', clickDrop: 'Clique ou arraste arquivos', loadedStyles: '{count} pastas carregadas, até {limit} imagens por estilo', styleSummary: '{count} imagens', reselectParent: 'Escolher pasta de novo', batchPreview: '{count} imagens carregadas, prévia das primeiras {visibleCount}', insert: 'Inserir @{token}', importFailed: 'Processamento falhou', retouch: 'Retocar', continueImport: 'Adicionar mais',
    promptAnalyzing: 'IA analisando imagens e prompt...', promptDone: 'Análise IA concluída', promptTitle: '>> Prompt', skillHint: 'a skill otimiza automaticamente', promptWithSkill: 'Digite o requisito principal; a skill completa os detalhes...', promptFree: 'Descreva em detalhe a imagem desejada...', wait: 'Aguarde', startRender: 'Iniciar render',
    modeTitle: 'Modo de geração', preview: 'Prévia', logs: 'Logs', clearPreview: 'Limpar prévia', clearPreviewTitle: 'Limpar histórico de prévias', emptyPreview: 'Área de prévia em espera', dragResize: 'Arraste para ajustar áreas', error: 'Erro: {code}', imageHint: 'Clique para ampliar; arraste para produto/referência', noLogs: 'Sem logs', logOutput: 'Saída dos logs', closeHint: 'ESC ou clique fora para fechar', localPreviewNotReady: 'URL local da prévia ainda não está pronta',
    usage: 'Uso', unlimited: 'Ilimitado', bill: 'Fatura', imageModel: 'Modelo imagem', textModel: 'Modelo texto', videoModel: 'Modelo vídeo', count: 'Quantidade', single: 'Único', concurrent: 'Concorrente', switchMode: 'Alternar para geração {mode}', aspectRatio: 'Proporção', chooseRatio: 'Escolher {ratio}', unsupportedRatio: '{model} não suporta {ratio}', resolution: 'Resolução', savePath: 'Caminho', chooseFolder: 'Escolher pasta...', browserDownload: 'Download padrão do navegador', openFolder: 'Abrir pasta atual',
    freeMode: '✍️ Modo livre', preset: '📋 Escolher prompt predefinido', noPreset: 'Nenhum, adicione com ⚙', managePrompts: 'Gerenciar prompts', freeOnly: 'Somente modo livre', customInput: '✏️ Entrada personalizada', customPlaceholder: 'Digite o conteúdo...', backToSelect: 'Voltar às opções', smartMode: 'Inteligente', fixedMode: 'Fixo', smartTemplates: 'Modelos inteligentes', fixedTemplates: 'Modelos fixos', current: 'Atual: {name}', skillParams: '⚙ Parâmetros', selectedCount: '{count} selecionados → {count} imagens', readParams: '📂 Ler params.txt da pasta', fileMode: 'Modo arquivo ativo. Lê params.txt em cada pasta de produto', aiEdit: 'Editar esta skill com IA', resizeUploadPrompt: 'Ajustar áreas de upload e prompt', videoReady: 'Sequência de vídeo pronta', uninstallConfirm: 'Desinstalar esta skill?',
  }),
  'ru-RU': buildCatalog({
    language: 'Язык', appName: '语策Agent', settings: 'Настройки', theme: 'Тема', themeCyber: 'Кибер', themeLight: 'Светлая', themeNeo: 'Нео', themeDark: 'Темная',
    open: 'Открыть', delete: 'Удалить', clear: 'Очистить', stop: 'Стоп', retry: 'Создать снова', edit: 'Изменить', cancel: 'Отмена', save: 'Сохранить', back: 'Назад', selectAll: 'Выбрать все', clearAll: 'Очистить',
    generating: 'Создание', stopped: 'Остановлено', failed: 'Ошибка', processing: 'Импорт', unavailable: 'Недоступно', completed: 'Готово', empty: 'Нет',
    image: 'Изображение', video: 'Видео', imageEngine: 'Движок изображений', aiChat: 'AI чат', aiChatDesc: 'Генерация изображений и подсказки', retouchTitle: 'Ретушь', retouchDesc: 'Улучшение и ретушь с AI',
    processingMode: 'Режим обработки', singleTitle: 'Один раз', singleDesc: 'Создать один набор товара', batchTitle: 'Пакетно', batchDesc: 'Запуск стилей по папкам',
    schedule: 'Расписание', scheduleEnabled: 'Включено, автозапуск рендера', scheduleSetup: 'Запланировать пакет', batchOnly: 'Только пакетный режим', countdown: 'Автозапуск через',
    stats: 'Статистика', total: 'Всего', done: 'Готово', pending: 'Ожидает', queue: 'Очередь', failedCount: 'Ошибки', threads: 'Потоки', smart: 'Умно',
    videoEngine: 'Видео-движок', viral: 'Разбор тренда', viralDesc: 'Анализ, сценарий и генерация', analyzeVideo: 'Анализ видео', analyzeDesc: 'Импорт и анализ клипов', script: 'Сценарий', scriptDesc: 'Создать сценарий по структуре', generateVideo: 'Создать видео', generateVideoDesc: 'Сториборд и очередь видео', creativeVideo: 'Креативное видео', customVideo: 'Свое видео', reservedCreative: 'Зарезервировано для креатива', reservedCustom: 'Зарезервировано для своего потока', materialVideo: 'Генерация видеоматериалов', materialVideoDesc: 'Создание в автоматическом режиме HappyHorse',
    product: 'Фото товара', reference: 'Референс', defaultStyle: 'Стиль по умолчанию', chooseParent: 'Выбрать родительскую папку', clickDrop: 'Нажмите или перетащите файлы', loadedStyles: 'Загружено папок: {count}, до {limit} фото на стиль', styleSummary: 'Фото товара: {count}', reselectParent: 'Выбрать папку снова', batchPreview: 'Загружено {count} фото, показаны первые {visibleCount}', insert: 'Вставить @{token}', importFailed: 'Ошибка обработки', retouch: 'Ретушь', continueImport: 'Добавить еще',
    promptAnalyzing: 'AI анализирует изображения и prompt...', promptDone: 'Анализ AI завершен', promptTitle: '>> Prompt', skillHint: 'навык оптимизирует автоматически', promptWithSkill: 'Введите основное требование, навык добавит детали...', promptFree: 'Подробно опишите нужное изображение...', wait: 'Подождите', startRender: 'Начать рендер',
    modeTitle: 'Режим генерации', preview: 'Предпросмотр', logs: 'Логи', clearPreview: 'Очистить просмотр', clearPreviewTitle: 'Очистить историю предпросмотра', emptyPreview: 'Зона предпросмотра ожидает', dragResize: 'Перетащите для изменения высоты', error: 'Ошибка: {code}', imageHint: 'Клик для увеличения, можно перетащить', noLogs: 'Логов нет', logOutput: 'Вывод логов', closeHint: 'ESC или клик снаружи для закрытия', localPreviewNotReady: 'Локальная ссылка предпросмотра не готова',
    usage: 'Использование', unlimited: 'Безлимит', bill: 'Счет', imageModel: 'Модель image', textModel: 'Модель text', videoModel: 'Модель video', count: 'Количество', single: 'Один', concurrent: 'Параллельно', switchMode: 'Переключить на {mode}', aspectRatio: 'Соотношение', chooseRatio: 'Выбрать {ratio}', unsupportedRatio: '{model} не поддерживает {ratio}', resolution: 'Разрешение', savePath: 'Путь сохранения', chooseFolder: 'Выбрать папку...', browserDownload: 'Загрузка браузера по умолчанию', openFolder: 'Открыть текущую папку',
    freeMode: '✍️ Свободный режим', preset: '📋 Выбрать prompt', noPreset: 'Нет, добавьте через ⚙', managePrompts: 'Управление prompt', freeOnly: 'Только свободный режим', customInput: '✏️ Свой ввод', customPlaceholder: 'Введите содержимое...', backToSelect: 'Назад к выбору', smartMode: 'Умный', fixedMode: 'Фиксированный', smartTemplates: 'Умные шаблоны', fixedTemplates: 'Фиксированные шаблоны', current: 'Текущий: {name}', skillParams: '⚙ Параметры', selectedCount: 'Выбрано {count} → {count} фото', readParams: '📂 Читать params.txt из папки', fileMode: 'Режим файла включен. Читает params.txt в каждой папке товара', aiEdit: 'Изменить навык через AI', resizeUploadPrompt: 'Изменить высоту зон загрузки и prompt', videoReady: 'Видеоряд готов', uninstallConfirm: 'Удалить этот навык?',
  }),
  'ar-SA': buildCatalog({
    language: 'اللغة', appName: '语策Agent', settings: 'الإعدادات', theme: 'السمة', themeCyber: 'سايبر', themeLight: 'فاتح', themeNeo: 'نيو', themeDark: 'داكن',
    open: 'فتح', delete: 'حذف', clear: 'مسح', stop: 'إيقاف', retry: 'إعادة التوليد', edit: 'تعديل', cancel: 'إلغاء', save: 'حفظ', back: 'رجوع', selectAll: 'تحديد الكل', clearAll: 'مسح',
    generating: 'جار التوليد', stopped: 'متوقف', failed: 'فشل', processing: 'جار الاستيراد', unavailable: 'غير متاح', completed: 'مكتمل', empty: 'لا يوجد',
    image: 'صورة', video: 'فيديو', imageEngine: 'محرك الصور', aiChat: 'دردشة AI', aiChatDesc: 'توليد الصور واستشارات المطالبات', retouchTitle: 'تحسين الصورة', retouchDesc: 'تحسين وتنقيح بالذكاء الاصطناعي',
    processingMode: 'وضع المعالجة', singleTitle: 'فردي', singleDesc: 'توليد مجموعة منتج واحدة', batchTitle: 'دفعة', batchDesc: 'تشغيل الأنماط حسب المجلدات',
    schedule: 'جدولة', scheduleEnabled: 'مفعلة، يبدأ التصيير تلقائيا', scheduleSetup: 'جدولة تنفيذ الدفعة', batchOnly: 'لوضع الدفعة فقط', countdown: 'البدء التلقائي خلال',
    stats: 'إحصاءات المهام', total: 'الإجمالي', done: 'مكتمل', pending: 'قيد الانتظار', queue: 'الطابور', failedCount: 'الفشل', threads: 'مسارات', smart: 'ذكي',
    videoEngine: 'محرك الفيديو', viral: 'تحليل رائج', viralDesc: 'تحليل وكتابة وتوليد', analyzeVideo: 'تحليل الفيديو', analyzeDesc: 'استيراد وتحليل المقاطع', script: 'النص', scriptDesc: 'إنشاء نص بنفس البنية', generateVideo: 'توليد فيديو', generateVideoDesc: 'لوحة قصة وطابور فيديو', creativeVideo: 'فيديو إبداعي', customVideo: 'فيديو مخصص', reservedCreative: 'محجوز للتوليد الإبداعي', reservedCustom: 'محجوز لسير مخصص', materialVideo: 'إنشاء مواد فيديو', materialVideoDesc: 'إنشاء باستخدام الوضع التلقائي في HappyHorse',
    product: 'صورة المنتج', reference: 'صورة مرجعية', defaultStyle: 'النمط الافتراضي', chooseParent: 'اختيار المجلد الرئيسي', clickDrop: 'انقر أو اسحب الملفات', loadedStyles: 'تم تحميل {count} مجلدات، حتى {limit} صور لكل نمط', styleSummary: '{count} صور منتج', reselectParent: 'اختيار المجلد مرة أخرى', batchPreview: 'تم تحميل {count} صور، عرض أول {visibleCount}', insert: 'إدراج @{token}', importFailed: 'فشلت المعالجة', retouch: 'تنقيح', continueImport: 'إضافة المزيد',
    promptAnalyzing: 'AI يحلل الصور والمطالبة...', promptDone: 'اكتمل تحليل AI', promptTitle: '>> المطالبة', skillHint: 'المهارة تحسن تلقائيا', promptWithSkill: 'أدخل الطلب الأساسي وستكمل المهارة التفاصيل...', promptFree: 'صف الصورة المطلوبة بالتفصيل...', wait: 'يرجى الانتظار', startRender: 'بدء التصيير',
    modeTitle: 'وضع التوليد', preview: 'معاينة', logs: 'السجلات', clearPreview: 'مسح المعاينة', clearPreviewTitle: 'مسح سجل المعاينة الحالي', emptyPreview: 'منطقة المعاينة في الانتظار', dragResize: 'اسحب لتغيير ارتفاع المناطق', error: 'خطأ: {code}', imageHint: 'انقر للتكبير واسحب إلى المنتج/المرجع', noLogs: 'لا توجد سجلات', logOutput: 'خرج السجلات', closeHint: 'ESC أو انقر خارجا للإغلاق', localPreviewNotReady: 'رابط المعاينة المحلي غير جاهز',
    usage: 'الاستخدام', unlimited: 'غير محدود', bill: 'الفاتورة', imageModel: 'نموذج الصور', textModel: 'نموذج النص', videoModel: 'نموذج الفيديو', count: 'العدد', single: 'فردي', concurrent: 'متزامن', switchMode: 'التبديل إلى توليد {mode}', aspectRatio: 'نسبة الصورة', chooseRatio: 'اختيار {ratio}', unsupportedRatio: '{model} لا يدعم {ratio}', resolution: 'الدقة', savePath: 'مسار الحفظ', chooseFolder: 'اختيار مجلد...', browserDownload: 'تنزيل المتصفح الافتراضي', openFolder: 'فتح مجلد الحفظ الحالي',
    freeMode: '✍️ وضع حر', preset: '📋 اختيار مطالبة جاهزة', noPreset: 'لا يوجد، أضف عبر ⚙', managePrompts: 'إدارة المطالبات', freeOnly: 'الوضع الحر فقط', customInput: '✏️ إدخال مخصص', customPlaceholder: 'أدخل المحتوى...', backToSelect: 'العودة للخيارات', smartMode: 'ذكي', fixedMode: 'ثابت', smartTemplates: 'قوالب ذكية', fixedTemplates: 'قوالب ثابتة', current: 'الحالي: {name}', skillParams: '⚙ المعلمات', selectedCount: 'تم اختيار {count} → {count} صور', readParams: '📂 قراءة params.txt من المجلد', fileMode: 'وضع الملف مفعل. يقرأ params.txt من كل مجلد منتج', aiEdit: 'تعديل هذه المهارة عبر AI', resizeUploadPrompt: 'تعديل ارتفاع الرفع والمطالبة', videoReady: 'تسلسل الفيديو جاهز', uninstallConfirm: 'هل تريد إلغاء تثبيت هذه المهارة؟',
  }),
  'hi-IN': buildCatalog({
    language: 'भाषा', appName: '语策Agent', settings: 'सेटिंग्स', theme: 'थीम', themeCyber: 'साइबर', themeLight: 'लाइट', themeNeo: 'नियो', themeDark: 'डार्क',
    open: 'खोलें', delete: 'हटाएं', clear: 'साफ करें', stop: 'रोकें', retry: 'फिर बनाएं', edit: 'संपादित करें', cancel: 'रद्द करें', save: 'सहेजें', back: 'वापस', selectAll: 'सब चुनें', clearAll: 'साफ करें',
    generating: 'बन रहा है', stopped: 'रुका', failed: 'विफल', processing: 'आयात हो रहा है', unavailable: 'उपलब्ध नहीं', completed: 'पूरा', empty: 'खाली',
    image: 'चित्र', video: 'वीडियो', imageEngine: 'चित्र इंजन', aiChat: 'AI चैट', aiChatDesc: 'चित्र जनरेशन और प्रॉम्प्ट सलाह', retouchTitle: 'चित्र सुधार', retouchDesc: 'AI सुधार और रीटच',
    processingMode: 'प्रोसेस मोड', singleTitle: 'एकल', singleDesc: 'एक उत्पाद सेट बनाएं', batchTitle: 'बैच', batchDesc: 'फोल्डर से स्टाइल चलाएं',
    schedule: 'शेड्यूल', scheduleEnabled: 'सक्रिय, समय पर रेंडर शुरू', scheduleSetup: 'बैच शेड्यूल करें', batchOnly: 'सिर्फ बैच मोड', countdown: 'ऑटो शुरू होने में',
    stats: 'कार्य आंकड़े', total: 'कुल', done: 'पूरा', pending: 'बाकी', queue: 'कतार', failedCount: 'विफल', threads: 'थ्रेड', smart: 'स्मार्ट',
    videoEngine: 'वीडियो इंजन', viral: 'वायरल विश्लेषण', viralDesc: 'विश्लेषण, स्क्रिप्ट और जनरेशन', analyzeVideo: 'वीडियो विश्लेषण', analyzeDesc: 'क्लिप आयात और विश्लेषण', script: 'स्क्रिप्ट', scriptDesc: 'संरचना से रीमेक स्क्रिप्ट', generateVideo: 'वीडियो बनाएं', generateVideoDesc: 'स्टोरीबोर्ड और वीडियो कतार', creativeVideo: 'क्रिएटिव वीडियो', customVideo: 'कस्टम वीडियो', reservedCreative: 'क्रिएटिव जनरेशन के लिए आरक्षित', reservedCustom: 'कस्टम प्रवाह के लिए आरक्षित', materialVideo: 'वीडियो सामग्री बनाएं', materialVideoDesc: 'HappyHorse ऑटो मोड से सामग्री बनाएं',
    product: 'उत्पाद चित्र', reference: 'संदर्भ चित्र', defaultStyle: 'डिफॉल्ट स्टाइल', chooseParent: 'मुख्य फोल्डर चुनें', clickDrop: 'क्लिक करें या फाइल छोड़ें', loadedStyles: '{count} स्टाइल फोल्डर लोड, हर स्टाइल में {limit} चित्र तक', styleSummary: '{count} उत्पाद चित्र', reselectParent: 'फोल्डर फिर चुनें', batchPreview: '{count} चित्र लोड, पहले {visibleCount} दिख रहे हैं', insert: '@{token} डालें', importFailed: 'प्रोसेस विफल', retouch: 'रीटच', continueImport: 'और जोड़ें',
    promptAnalyzing: 'AI चित्र और प्रॉम्प्ट देख रहा है...', promptDone: 'AI विश्लेषण पूरा', promptTitle: '>> प्रॉम्प्ट', skillHint: 'स्किल अपने आप बेहतर करेगी', promptWithSkill: 'मुख्य जरूरत लिखें, स्किल विवरण पूरा करेगी...', promptFree: 'चाहे गए चित्र को विस्तार से बताएं...', wait: 'कृपया प्रतीक्षा करें', startRender: 'रेंडर शुरू करें',
    modeTitle: 'जनरेशन मोड', preview: 'पूर्वावलोकन', logs: 'लॉग', clearPreview: 'पूर्वावलोकन साफ', clearPreviewTitle: 'मौजूदा पूर्वावलोकन इतिहास साफ करें', emptyPreview: 'चित्र पूर्वावलोकन प्रतीक्षा में', dragResize: 'ऊंचाई बदलने के लिए खींचें', error: 'त्रुटि: {code}', imageHint: 'बड़ा करने को क्लिक करें; उत्पाद/संदर्भ पर खींचें', noLogs: 'कोई लॉग नहीं', logOutput: 'जनरेशन लॉग आउटपुट', closeHint: 'ESC या बाहर क्लिक कर बंद करें', localPreviewNotReady: 'स्थानीय पूर्वावलोकन URL तैयार नहीं',
    usage: 'उपयोग', unlimited: 'असीमित', bill: 'बिल', imageModel: 'चित्र मॉडल', textModel: 'टेक्स्ट मॉडल', videoModel: 'वीडियो मॉडल', count: 'संख्या', single: 'एकल', concurrent: 'साथ-साथ', switchMode: '{mode} जनरेशन पर जाएं', aspectRatio: 'चित्र अनुपात', chooseRatio: '{ratio} चुनें', unsupportedRatio: '{model} {ratio} को सपोर्ट नहीं करता', resolution: 'रिज़ॉल्यूशन', savePath: 'सेव पथ', chooseFolder: 'फोल्डर चुनें...', browserDownload: 'ब्राउज़र डिफॉल्ट डाउनलोड', openFolder: 'मौजूदा सेव फोल्डर खोलें',
    freeMode: '✍️ फ्री मोड', preset: '📋 प्रॉम्प्ट प्रीसेट चुनें', noPreset: 'कोई नहीं, ⚙ से जोड़ें', managePrompts: 'प्रॉम्प्ट प्रबंधन', freeOnly: 'सिर्फ फ्री मोड', customInput: '✏️ कस्टम इनपुट', customPlaceholder: 'सामग्री लिखें...', backToSelect: 'विकल्पों पर लौटें', smartMode: 'स्मार्ट', fixedMode: 'फिक्स्ड', smartTemplates: 'स्मार्ट टेम्पलेट', fixedTemplates: 'फिक्स्ड टेम्पलेट', current: 'मौजूदा: {name}', skillParams: '⚙ स्किल पैरामीटर', selectedCount: '{count} चुने → {count} चित्र', readParams: '📂 इनपुट फोल्डर से params.txt पढ़ें', fileMode: 'फाइल मोड चालू। हर उत्पाद फोल्डर से params.txt पढ़ेगा', aiEdit: 'AI से यह स्किल संपादित करें', resizeUploadPrompt: 'अपलोड और प्रॉम्प्ट क्षेत्र की ऊंचाई बदलें', videoReady: 'वीडियो क्रम तैयार', uninstallConfirm: 'यह स्किल हटाएं?',
  }),
  'id-ID': buildCatalog({
    language: 'Bahasa', appName: '语策Agent', settings: 'Pengaturan', theme: 'Tema', themeCyber: 'Siber', themeLight: 'Terang', themeNeo: 'Neo', themeDark: 'Gelap',
    open: 'Buka', delete: 'Hapus', clear: 'Bersihkan', stop: 'Hentikan', retry: 'Buat ulang', edit: 'Edit', cancel: 'Batal', save: 'Simpan', back: 'Kembali', selectAll: 'Pilih semua', clearAll: 'Bersihkan',
    generating: 'Membuat', stopped: 'Dihentikan', failed: 'Gagal', processing: 'Mengimpor', unavailable: 'Tidak tersedia', completed: 'Selesai', empty: 'Kosong',
    image: 'Gambar', video: 'Video', imageEngine: 'Mesin Gambar', aiChat: 'Chat AI', aiChatDesc: 'Pembuatan gambar dan konsultasi prompt', retouchTitle: 'Retouch gambar', retouchDesc: 'Peningkatan dan retouch AI',
    processingMode: 'Mode proses', singleTitle: 'Tunggal', singleDesc: 'Buat satu set produk', batchTitle: 'Batch', batchDesc: 'Jalankan gaya dari folder',
    schedule: 'Jadwal', scheduleEnabled: 'Aktif, render mulai otomatis', scheduleSetup: 'Jadwalkan batch', batchOnly: 'Hanya mode batch', countdown: 'Mulai otomatis dalam',
    stats: 'Statistik', total: 'Total', done: 'Selesai', pending: 'Tertunda', queue: 'Antrean', failedCount: 'Gagal', threads: 'Thread', smart: 'Cerdas',
    videoEngine: 'Mesin Video', viral: 'Analisis viral', viralDesc: 'Analisis, skrip, dan hasilkan', analyzeVideo: 'Analisis video', analyzeDesc: 'Impor dan analisis klip', script: 'Skrip', scriptDesc: 'Buat skrip remake', generateVideo: 'Buat video', generateVideoDesc: 'Storyboard dan antrean video', creativeVideo: 'Video kreatif', customVideo: 'Video kustom', reservedCreative: 'Disiapkan untuk generasi kreatif', reservedCustom: 'Disiapkan untuk alur kustom', materialVideo: 'Buat Materi Video', materialVideoDesc: 'Buat dengan mode otomatis HappyHorse',
    product: 'Gambar produk', reference: 'Gambar referensi', defaultStyle: 'Gaya default', chooseParent: 'Pilih folder induk', clickDrop: 'Klik atau seret file', loadedStyles: '{count} folder gaya dimuat, hingga {limit} gambar per gaya', styleSummary: '{count} gambar produk', reselectParent: 'Pilih ulang folder induk', batchPreview: '{count} gambar dimuat, pratinjau {visibleCount} pertama', insert: 'Sisipkan @{token}', importFailed: 'Proses gagal', retouch: 'Retouch', continueImport: 'Tambah lagi',
    promptAnalyzing: 'AI menganalisis gambar dan prompt...', promptDone: 'Analisis AI selesai', promptTitle: '>> Prompt', skillHint: 'skill akan mengoptimalkan otomatis', promptWithSkill: 'Masukkan kebutuhan utama; skill melengkapi detail...', promptFree: 'Jelaskan gambar yang diinginkan secara detail...', wait: 'Mohon tunggu', startRender: 'Mulai render',
    modeTitle: 'Mode pembuatan', preview: 'Pratinjau', logs: 'Log', clearPreview: 'Bersihkan pratinjau', clearPreviewTitle: 'Bersihkan riwayat pratinjau', emptyPreview: 'Area pratinjau menunggu', dragResize: 'Seret untuk mengubah tinggi area', error: 'Error: {code}', imageHint: 'Klik untuk zoom; seret ke produk/referensi', noLogs: 'Belum ada log', logOutput: 'Output log pembuatan', closeHint: 'ESC atau klik luar untuk menutup', localPreviewNotReady: 'URL pratinjau lokal belum siap',
    usage: 'Pemakaian', unlimited: 'Tak terbatas', bill: 'Tagihan', imageModel: 'Model gambar', textModel: 'Model teks', videoModel: 'Model video', count: 'Jumlah', single: 'Tunggal', concurrent: 'Bersamaan', switchMode: 'Beralih ke pembuatan {mode}', aspectRatio: 'Rasio gambar', chooseRatio: 'Pilih {ratio}', unsupportedRatio: '{model} tidak mendukung {ratio}', resolution: 'Resolusi', savePath: 'Path simpan', chooseFolder: 'Pilih folder...', browserDownload: 'Unduhan default browser', openFolder: 'Buka folder simpan saat ini',
    freeMode: '✍️ Mode bebas', preset: '📋 Pilih prompt preset', noPreset: 'Belum ada, tambah dengan ⚙', managePrompts: 'Kelola prompt', freeOnly: 'Hanya mode bebas', customInput: '✏️ Input kustom', customPlaceholder: 'Masukkan konten...', backToSelect: 'Kembali ke opsi', smartMode: 'Cerdas', fixedMode: 'Tetap', smartTemplates: 'Template cerdas', fixedTemplates: 'Template tetap', current: 'Saat ini: {name}', skillParams: '⚙ Parameter skill', selectedCount: '{count} dipilih → {count} gambar', readParams: '📂 Baca params.txt dari folder', fileMode: 'Mode file aktif. Membaca params.txt dari tiap folder produk', aiEdit: 'Edit skill ini dengan AI', resizeUploadPrompt: 'Atur tinggi area upload dan prompt', videoReady: 'Urutan video siap', uninstallConfirm: 'Hapus skill ini?',
  }),
  'vi-VN': buildCatalog({
    language: 'Ngôn ngữ', appName: '语策Agent', settings: 'Cài đặt', theme: 'Giao diện', themeCyber: 'Cyber', themeLight: 'Sáng', themeNeo: 'Neo', themeDark: 'Tối',
    open: 'Mở', delete: 'Xóa', clear: 'Dọn', stop: 'Dừng', retry: 'Tạo lại', edit: 'Sửa', cancel: 'Hủy', save: 'Lưu', back: 'Quay lại', selectAll: 'Chọn tất cả', clearAll: 'Dọn',
    generating: 'Đang tạo', stopped: 'Đã dừng', failed: 'Thất bại', processing: 'Đang nhập', unavailable: 'Không khả dụng', completed: 'Hoàn tất', empty: 'Trống',
    image: 'Ảnh', video: 'Video', imageEngine: 'Bộ tạo ảnh', aiChat: 'Chat AI', aiChatDesc: 'Tạo ảnh và tư vấn prompt', retouchTitle: 'Chỉnh ảnh', retouchDesc: 'Cải thiện và chỉnh sửa bằng AI',
    processingMode: 'Chế độ xử lý', singleTitle: 'Đơn lẻ', singleDesc: 'Tạo một bộ sản phẩm', batchTitle: 'Hàng loạt', batchDesc: 'Chạy style theo thư mục',
    schedule: 'Lịch chạy', scheduleEnabled: 'Đã bật, tự chạy render', scheduleSetup: 'Lên lịch chạy hàng loạt', batchOnly: 'Chỉ dùng ở chế độ hàng loạt', countdown: 'Tự chạy sau',
    stats: 'Thống kê', total: 'Tổng', done: 'Xong', pending: 'Chờ', queue: 'Hàng đợi', failedCount: 'Lỗi', threads: 'Luồng', smart: 'Thông minh',
    videoEngine: 'Bộ tạo video', viral: 'Phân tích viral', viralDesc: 'Phân tích, kịch bản và tạo', analyzeVideo: 'Phân tích video', analyzeDesc: 'Nhập và phân tích clip', script: 'Kịch bản', scriptDesc: 'Tạo kịch bản remake', generateVideo: 'Tạo video', generateVideoDesc: 'Storyboard và hàng đợi video', creativeVideo: 'Video sáng tạo', customVideo: 'Video tùy chỉnh', reservedCreative: 'Dành cho tạo sáng tạo', reservedCustom: 'Dành cho quy trình tùy chỉnh', materialVideo: 'Tạo tư liệu video', materialVideoDesc: 'Tạo bằng chế độ tự động HappyHorse',
    product: 'Ảnh sản phẩm', reference: 'Ảnh tham khảo', defaultStyle: 'Style mặc định', chooseParent: 'Chọn thư mục cha', clickDrop: 'Bấm hoặc kéo thả tệp', loadedStyles: 'Đã tải {count} thư mục style, tối đa {limit} ảnh mỗi style', styleSummary: '{count} ảnh sản phẩm', reselectParent: 'Chọn lại thư mục cha', batchPreview: 'Đã tải {count} ảnh, xem trước {visibleCount} ảnh đầu', insert: 'Chèn @{token}', importFailed: 'Xử lý lỗi', retouch: 'Chỉnh ảnh', continueImport: 'Thêm nữa',
    promptAnalyzing: 'AI đang phân tích ảnh và prompt...', promptDone: 'Phân tích AI xong', promptTitle: '>> Prompt', skillHint: 'skill sẽ tự tối ưu', promptWithSkill: 'Nhập yêu cầu chính, skill sẽ bổ sung chi tiết...', promptFree: 'Mô tả chi tiết hình ảnh bạn muốn...', wait: 'Vui lòng đợi', startRender: 'Bắt đầu render',
    modeTitle: 'Chế độ tạo', preview: 'Xem trước', logs: 'Nhật ký', clearPreview: 'Dọn xem trước', clearPreviewTitle: 'Dọn lịch sử xem trước', emptyPreview: 'Khu xem trước đang chờ', dragResize: 'Kéo để chỉnh chiều cao', error: 'Lỗi: {code}', imageHint: 'Bấm để phóng to; kéo vào sản phẩm/tham khảo', noLogs: 'Chưa có nhật ký', logOutput: 'Đầu ra nhật ký', closeHint: 'ESC hoặc bấm ngoài để đóng', localPreviewNotReady: 'URL xem trước cục bộ chưa sẵn sàng',
    usage: 'Sử dụng', unlimited: 'Không giới hạn', bill: 'Hóa đơn', imageModel: 'Model ảnh', textModel: 'Model văn bản', videoModel: 'Model video', count: 'Số lượng', single: 'Đơn', concurrent: 'Đồng thời', switchMode: 'Chuyển sang tạo {mode}', aspectRatio: 'Tỉ lệ ảnh', chooseRatio: 'Chọn {ratio}', unsupportedRatio: '{model} không hỗ trợ {ratio}', resolution: 'Độ phân giải', savePath: 'Đường dẫn lưu', chooseFolder: 'Chọn thư mục...', browserDownload: 'Tải xuống mặc định trình duyệt', openFolder: 'Mở thư mục lưu hiện tại',
    freeMode: '✍️ Chế độ tự do', preset: '📋 Chọn prompt mẫu', noPreset: 'Chưa có, thêm bằng ⚙', managePrompts: 'Quản lý prompt', freeOnly: 'Chỉ chế độ tự do', customInput: '✏️ Nhập tùy chỉnh', customPlaceholder: 'Nhập nội dung...', backToSelect: 'Quay lại tùy chọn', smartMode: 'Thông minh', fixedMode: 'Cố định', smartTemplates: 'Mẫu thông minh', fixedTemplates: 'Mẫu cố định', current: 'Hiện tại: {name}', skillParams: '⚙ Tham số skill', selectedCount: 'Đã chọn {count} → {count} ảnh', readParams: '📂 Đọc params.txt từ thư mục', fileMode: 'Đã bật chế độ tệp. Đọc params.txt từ mỗi thư mục sản phẩm', aiEdit: 'Sửa skill này bằng AI', resizeUploadPrompt: 'Chỉnh chiều cao vùng tải lên và prompt', videoReady: 'Chuỗi video đã sẵn sàng', uninstallConfirm: 'Gỡ skill này?',
  }),
  'th-TH': buildCatalog({
    language: 'ภาษา', appName: '语策Agent', settings: 'ตั้งค่า', theme: 'ธีม', themeCyber: 'ไซเบอร์', themeLight: 'สว่าง', themeNeo: 'นีโอ', themeDark: 'มืด',
    open: 'เปิด', delete: 'ลบ', clear: 'ล้าง', stop: 'หยุด', retry: 'สร้างใหม่', edit: 'แก้ไข', cancel: 'ยกเลิก', save: 'บันทึก', back: 'กลับ', selectAll: 'เลือกทั้งหมด', clearAll: 'ล้าง',
    generating: 'กำลังสร้าง', stopped: 'หยุดแล้ว', failed: 'ล้มเหลว', processing: 'กำลังนำเข้า', unavailable: 'ใช้ไม่ได้', completed: 'เสร็จแล้ว', empty: 'ไม่มี',
    image: 'รูปภาพ', video: 'วิดีโอ', imageEngine: 'เอนจินรูปภาพ', aiChat: 'แชท AI', aiChatDesc: 'สร้างรูปและให้คำปรึกษา prompt', retouchTitle: 'รีทัชรูป', retouchDesc: 'ปรับแต่งและรีทัชด้วย AI',
    processingMode: 'โหมดประมวลผล', singleTitle: 'ครั้งเดียว', singleDesc: 'สร้างชุดสินค้าหนึ่งชุด', batchTitle: 'ชุดงาน', batchDesc: 'รันสไตล์ตามโฟลเดอร์',
    schedule: 'ตั้งเวลา', scheduleEnabled: 'เปิดแล้ว เริ่มเรนเดอร์อัตโนมัติ', scheduleSetup: 'ตั้งเวลาชุดงาน', batchOnly: 'ใช้ได้เฉพาะโหมดชุดงาน', countdown: 'เริ่มอัตโนมัติใน',
    stats: 'สถิติงาน', total: 'ทั้งหมด', done: 'เสร็จ', pending: 'รอ', queue: 'คิว', failedCount: 'ล้มเหลว', threads: 'เธรด', smart: 'สมาร์ท',
    videoEngine: 'เอนจินวิดีโอ', viral: 'วิเคราะห์ไวรัล', viralDesc: 'วิเคราะห์ สคริปต์ และสร้าง', analyzeVideo: 'วิเคราะห์วิดีโอ', analyzeDesc: 'นำเข้าและวิเคราะห์คลิป', script: 'สคริปต์', scriptDesc: 'สร้างสคริปต์รีเมก', generateVideo: 'สร้างวิดีโอ', generateVideoDesc: 'สตอรี่บอร์ดและคิววิดีโอ', creativeVideo: 'วิดีโอสร้างสรรค์', customVideo: 'วิดีโอกำหนดเอง', reservedCreative: 'สำรองสำหรับการสร้างแบบสร้างสรรค์', reservedCustom: 'สำรองสำหรับขั้นตอนกำหนดเอง', materialVideo: 'สร้างสื่อวิดีโอ', materialVideoDesc: 'สร้างด้วยโหมดอัตโนมัติของ HappyHorse',
    product: 'รูปสินค้า', reference: 'รูปอ้างอิง', defaultStyle: 'สไตล์เริ่มต้น', chooseParent: 'เลือกโฟลเดอร์หลัก', clickDrop: 'คลิกหรือลากไฟล์', loadedStyles: 'โหลด {count} โฟลเดอร์สไตล์ สูงสุด {limit} รูปต่อสไตล์', styleSummary: 'รูปสินค้า {count} รูป', reselectParent: 'เลือกโฟลเดอร์ใหม่', batchPreview: 'โหลด {count} รูป แสดงตัวอย่าง {visibleCount} รูปแรก', insert: 'แทรก @{token}', importFailed: 'ประมวลผลล้มเหลว', retouch: 'รีทัช', continueImport: 'เพิ่มต่อ',
    promptAnalyzing: 'AI กำลังวิเคราะห์รูปและ prompt...', promptDone: 'วิเคราะห์ AI เสร็จแล้ว', promptTitle: '>> Prompt', skillHint: 'สกิลจะปรับให้อัตโนมัติ', promptWithSkill: 'ใส่ความต้องการหลัก สกิลจะเติมรายละเอียด...', promptFree: 'อธิบายรูปที่ต้องการอย่างละเอียด...', wait: 'โปรดรอ', startRender: 'เริ่มเรนเดอร์',
    modeTitle: 'โหมดสร้าง', preview: 'ตัวอย่าง', logs: 'บันทึก', clearPreview: 'ล้างตัวอย่าง', clearPreviewTitle: 'ล้างประวัติตัวอย่าง', emptyPreview: 'พื้นที่ตัวอย่างรอทำงาน', dragResize: 'ลากเพื่อปรับความสูง', error: 'ข้อผิดพลาด: {code}', imageHint: 'คลิกเพื่อขยาย ลากไปยังสินค้า/อ้างอิงได้', noLogs: 'ยังไม่มีบันทึก', logOutput: 'ผลลัพธ์บันทึก', closeHint: 'กด ESC หรือคลิกด้านนอกเพื่อปิด', localPreviewNotReady: 'URL ตัวอย่างในเครื่องยังไม่พร้อม',
    usage: 'การใช้งาน', unlimited: 'ไม่จำกัด', bill: 'บิล', imageModel: 'โมเดลรูป', textModel: 'โมเดลข้อความ', videoModel: 'โมเดลวิดีโอ', count: 'จำนวน', single: 'เดี่ยว', concurrent: 'พร้อมกัน', switchMode: 'เปลี่ยนเป็นการสร้าง {mode}', aspectRatio: 'สัดส่วนรูป', chooseRatio: 'เลือก {ratio}', unsupportedRatio: '{model} ไม่รองรับ {ratio}', resolution: 'ความละเอียด', savePath: 'ที่บันทึก', chooseFolder: 'เลือกโฟลเดอร์...', browserDownload: 'ดาวน์โหลดเริ่มต้นของเบราว์เซอร์', openFolder: 'เปิดโฟลเดอร์บันทึกปัจจุบัน',
    freeMode: '✍️ โหมดอิสระ', preset: '📋 เลือก prompt สำเร็จรูป', noPreset: 'ยังไม่มี เพิ่มด้วย ⚙', managePrompts: 'จัดการ prompt', freeOnly: 'เฉพาะโหมดอิสระ', customInput: '✏️ กำหนดเอง', customPlaceholder: 'ใส่เนื้อหา...', backToSelect: 'กลับไปตัวเลือก', smartMode: 'สมาร์ท', fixedMode: 'คงที่', smartTemplates: 'เทมเพลตสมาร์ท', fixedTemplates: 'เทมเพลตคงที่', current: 'ปัจจุบัน: {name}', skillParams: '⚙ พารามิเตอร์สกิล', selectedCount: 'เลือก {count} → สร้าง {count} รูป', readParams: '📂 อ่าน params.txt จากโฟลเดอร์', fileMode: 'เปิดโหมดไฟล์ อ่าน params.txt จากแต่ละโฟลเดอร์สินค้า', aiEdit: 'แก้ไขสกิลนี้ด้วย AI', resizeUploadPrompt: 'ปรับความสูงพื้นที่อัปโหลดและ prompt', videoReady: 'ลำดับวิดีโอพร้อมแล้ว', uninstallConfirm: 'ถอนการติดตั้งสกิลนี้?',
  }),
};
