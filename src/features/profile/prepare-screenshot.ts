import { File, Paths } from 'expo-file-system';
import { uuid } from 'expo-modules-core';
import { Image } from 'react-native-compressor';

export async function prepareScreenshot(source: string) {
  // Request encoded pixels. In file mode the compressor may return the original
  // PNG/HEIC when it is smaller, and it copies source EXIF into output files.
  for (const edge of [1600, 1200, 800]) {
    const jpeg = await Image.compress(source, {
      compressionMethod: 'auto', maxWidth: edge, maxHeight: edge, quality: 0.8, output: 'jpg', returnableOutputType: 'base64',
    });
    if (!jpeg.startsWith('/9j/')) throw new Error('Screenshot JPEG encoding failed');
    const file = new File(Paths.cache, `feedback-${uuid.v4()}.jpg`);
    const release = () => { if (file.exists) file.delete(); };
    try {
      file.create();
      file.write(jpeg, { encoding: 'base64' });
      if (file.size > 0 && file.size <= 2 * 1024 * 1024) return { uri: file.uri, release };
    } catch (error) { release(); throw error; }
    release();
  }
  throw new Error('Could not prepare screenshot');
}
