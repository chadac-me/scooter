// Another client's edits, applied to this tab's model.

/** Applies a send-queue flush, recalculating once rather than once per edit. */
export const applyRemoteDiffs = (model, diffs) => {
  model.pauseEvaluation();
  try {
    model.applyExternalDiffs(diffs);
  } finally {
    model.resumeEvaluation();
  }
  model.evaluate();
};
