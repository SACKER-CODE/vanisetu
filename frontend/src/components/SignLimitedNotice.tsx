/** Required honesty label (SPEC section 7). The meaning must not change. */
export default function SignLimitedNotice() {
  return (
    <p className="rounded-lg border-2 border-amber-700 bg-amber-50 p-3 text-amber-950">
      <strong>Sign recognition: Limited prototype.</strong> Recognises only the phrases this user has taught on this
      device. It is not a general ISL translator and has not been validated with fluent Deaf signers. A general model
      trained with Deaf ISL users is our next phase.
    </p>
  );
}
