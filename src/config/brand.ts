import brandConfig from '../../brand.config.json';

export type BrandConfig = {
  version: string;
  appName: string;
  shortName: string;
  aiAssistantName: string;
  productName: string;
  windowTitle: string;
  htmlTitle: string;
  description: string;
  outputFolderName: string;
  storagePrefix: string;
  bundleIdentifier: string;
  binaryName: string;
};

export const BRAND = brandConfig as BrandConfig;
