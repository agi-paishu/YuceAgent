// UploadPanel: The complete dual-track upload area with mode toggles
// Contains: product upload zone, reference upload zone

import type { BatchProductStyle, ImageItem, UploadMode } from '../../types';
import { useI18n } from '../../i18n';
import ImageUploadZone from './ImageUploadZone';

interface UploadPanelProps {
  productImages: ImageItem[];
  referenceImages: ImageItem[];
  batchProductStyles?: BatchProductStyle[];
  uploadMode: UploadMode;
  onProductUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRefUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onProductPathUpload?: () => void;
  onRefPathUpload?: () => void;
  onProductFilesDrop: (files: File[]) => void;
  onRefFilesDrop: (files: File[]) => void;
  onRemoveProduct: (id: string) => void;
  onRemoveProductStyle?: (styleName: string) => void;
  onRemoveRef: (id: string) => void;
  onEditImage?: (image: ImageItem) => void;
  onInsertPromptToken?: (token: string) => void;
  onGeneratedImageDropToProduct?: (sourcePath: string) => void;
  onGeneratedImageDropToReference?: (sourcePath: string) => void;
  onSelectProductFolder?: () => void;
  completedProductStyleNames?: string[];
  failedProductStyleNames?: string[];
  productStyleFilter?: 'all' | 'success' | 'failed';
  onProductStyleFilterChange?: (filter: 'all' | 'success' | 'failed') => void;
  onRetryFailedProductStyles?: () => void;
  onMoveFailedProductStyles?: () => void;
  useBatchParameterFile?: boolean;
  useBatchReferenceFolder?: boolean;
  onUseBatchParameterFileChange?: (value: boolean) => void;
  onUseBatchReferenceFolderChange?: (value: boolean) => void;
}

function CompactSegmentedControl({
  leftLabel,
  rightLabel,
  leftActive,
  onLeft,
  onRight,
}: {
  leftLabel: string;
  rightLabel: string;
  leftActive: boolean;
  onLeft: () => void;
  onRight: () => void;
}) {
  const fileActiveClass = 'border-green-400/45 bg-green-400/15 text-green-300';
  const fixedActiveClass = 'border-border-line/35 bg-slate-500/18 text-text-main/62';
  const inactiveClass = 'border-transparent bg-transparent text-text-main/45 hover:bg-white/5 hover:text-text-main/72';

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_44px] rounded-ui-sm border-line border-border-line/15 bg-bg-input/70 p-0.5">
      <button
        type="button"
        onClick={onLeft}
        className={`min-w-0 truncate rounded-ui-sm border-line px-1.5 text-ui-micro font-black transition-colors ${leftActive ? fileActiveClass : inactiveClass}`}
      >
        {leftLabel}
      </button>
      <button
        type="button"
        onClick={onRight}
        className={`rounded-ui-sm border-line px-1.5 text-ui-micro font-black transition-colors ${!leftActive ? fixedActiveClass : inactiveClass}`}
      >
        {rightLabel}
      </button>
    </div>
  );
}

export default function UploadPanel({
  productImages, referenceImages, batchProductStyles = [],
  uploadMode,
  onProductUpload, onRefUpload, onProductPathUpload, onRefPathUpload, onProductFilesDrop, onRefFilesDrop,
  onRemoveProduct, onRemoveProductStyle, onRemoveRef,
  onEditImage,
  onInsertPromptToken,
  onGeneratedImageDropToProduct,
  onGeneratedImageDropToReference,
  onSelectProductFolder,
  completedProductStyleNames = [],
  failedProductStyleNames = [],
  productStyleFilter = 'all',
  onProductStyleFilterChange,
  onRetryFailedProductStyles,
  onMoveFailedProductStyles,
  useBatchParameterFile = false,
  useBatchReferenceFolder = false,
  onUseBatchParameterFileChange,
  onUseBatchReferenceFolderChange,
}: UploadPanelProps) {
  const { t } = useI18n();
  const showBatchControls = uploadMode === 'batch';

  return (
    <div className="h-full flex flex-col gap-2 min-h-0">
      {/* Dual-track upload zones */}
      <div className="flex-1 min-h-0 flex flex-col gap-1.5">
        {showBatchControls && (
          <div className="grid h-8 shrink-0 grid-cols-[minmax(96px,1fr)_minmax(118px,1.12fr)] gap-1.5 rounded-ui-md border-line border-border-line/15 bg-bg-panel/55 p-1">
            <CompactSegmentedControl
              leftLabel={t('upload.batchParamTxt')}
              rightLabel={t('upload.batchFixed')}
              leftActive={useBatchParameterFile}
              onLeft={() => onUseBatchParameterFileChange?.(true)}
              onRight={() => onUseBatchParameterFileChange?.(false)}
            />
            <CompactSegmentedControl
              leftLabel={t('upload.batchReferenceFolder')}
              rightLabel={t('upload.batchFixed')}
              leftActive={useBatchReferenceFolder}
              onLeft={() => onUseBatchReferenceFolderChange?.(true)}
              onRight={() => onUseBatchReferenceFolderChange?.(false)}
            />
          </div>
        )}
        <ImageUploadZone
          images={productImages}
          maxCount={5}
          label={t('upload.product')}
          colorClass="primary"
          uploadMode={uploadMode}
          onUpload={onProductUpload}
          onPathUpload={onProductPathUpload}
          onFilesDrop={onProductFilesDrop}
          onRemove={onRemoveProduct}
          onEditImage={onEditImage}
          onInsertPromptToken={onInsertPromptToken}
          onGeneratedImageDrop={onGeneratedImageDropToProduct}
          onSelectFolder={onSelectProductFolder}
          batchStyles={batchProductStyles}
          onRemoveStyle={onRemoveProductStyle}
          batchProductUploadLimit={5}
          completedStyleNames={completedProductStyleNames}
          failedStyleNames={failedProductStyleNames}
          styleFilter={productStyleFilter}
          onStyleFilterChange={onProductStyleFilterChange}
          onRetryFailedStyles={onRetryFailedProductStyles}
          onMoveFailedStyles={onMoveFailedProductStyles}
          folderMode
        />
      </div>
      <div className="flex-1 min-h-0 flex">
        <ImageUploadZone
          images={referenceImages}
          maxCount={5}
          label={t('upload.reference')}
          colorClass="secondary"
          uploadMode="single"
          onUpload={onRefUpload}
          onPathUpload={onRefPathUpload}
          onFilesDrop={onRefFilesDrop}
          onRemove={onRemoveRef}
          onEditImage={onEditImage}
          onInsertPromptToken={onInsertPromptToken}
          onGeneratedImageDrop={onGeneratedImageDropToReference}
        />
      </div>
    </div>
  );
}
