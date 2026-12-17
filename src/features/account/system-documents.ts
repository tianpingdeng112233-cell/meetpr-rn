import { requireNativeModule } from 'expo-modules-core';

type SystemDocuments = {
  openFiling(): Promise<boolean>;
  saveCsv(source: string): Promise<boolean>;
};

export const systemDocuments = () => requireNativeModule<SystemDocuments>('SystemDocuments');
