export const IMAGE_REF_PREFIX = 'imgref://';

type ElementImageFields = {
  content?: unknown;
  mediaAuxiliary?: unknown;
  savedReferenceImage?: unknown;
  savedReferenceImages?: unknown;
  flowReferenceImages?: unknown;
  savedFrameImages?: unknown;
};

export function collectElementImageRefs(refs: Set<string>, element?: ElementImageFields) {
  if (!element) return;
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.startsWith(IMAGE_REF_PREFIX)) refs.add(value);
  };
  add(element.content);
  add(element.savedReferenceImage);
  if (Array.isArray(element.mediaAuxiliary)) {
    for (const artifact of element.mediaAuxiliary) add(artifact?.content);
  }
  for (const field of [element.savedReferenceImages, element.flowReferenceImages, element.savedFrameImages]) {
    if (typeof field !== 'string' || !field.includes(IMAGE_REF_PREFIX)) continue;
    try {
      const items: unknown = JSON.parse(field);
      if (Array.isArray(items)) {
        for (const item of items) add(typeof item === 'string' ? item : item?.image);
      }
    } catch {
      // Legacy plain single-reference values can also occur here.
      add(field);
    }
  }
}
