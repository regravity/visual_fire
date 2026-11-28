export interface ElectronDesktopAPI {
  isElectron: boolean;
  platform: string;
  saveBinaryFile: (payload: {
    defaultName: string;
    filters: { name: string; extensions: string[] }[];
    base64Data: string;
  }) => Promise<{ saved: boolean; filePath?: string }>;
  saveTextFile: (payload: {
    defaultName: string;
    filters: { name: string; extensions: string[] }[];
    content: string;
  }) => Promise<{ saved: boolean; filePath?: string }>;
  openPatchFile: () => Promise<{ canceled: boolean; filePath?: string; content?: string }>;
}

declare global {
  interface Window {
    kromaDesktop?: ElectronDesktopAPI;
  }
}
