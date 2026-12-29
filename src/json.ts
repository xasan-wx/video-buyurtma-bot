// BigInt JSON javoblarida satr bo'lib ketadi
(BigInt.prototype as unknown as { toJSON(): string }).toJSON = function (this: bigint) {
  return this.toString();
};
export {};
