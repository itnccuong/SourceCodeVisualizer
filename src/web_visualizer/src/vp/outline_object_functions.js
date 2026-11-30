/**
 *  Class that contains functions for outline objects, (that come from
 *   the IDE).
 *  It's only functions, because the data itself is defined on IDE-
 *   side.
 **/
class OutlineEntityFunctions {
  constructor() { alert("OutlineEntityFunctions cannot be initialized"); }
  // ------------------------------------------------------
  /**
   *   compares, if the outline objects essentially are the same
   **/
  static equals (obj1, obj2)
  {
    if (!obj1 || !obj2 || obj1.CLASS_TYPE !== obj2.CLASS_TYPE || obj1.uri !== obj2.uri
        || obj1.language !== obj2.language)
      return false;
    if (obj1.CLASS_TYPE === "File") return true;
    if (obj1.CLASS_TYPE !== "Symbol") return false;
    const raw1 = this.isRawSource(obj1), raw2 = this.isRawSource(obj2);
    if (raw1 || raw2)
      return raw1 && raw2
        && obj1.sourceReference.documentHash === obj2.sourceReference.documentHash
        && this.rangesEqual(obj1.sourceReference.symbol.selection, obj2.sourceReference.symbol.selection);
    if (obj1.language === "c" || obj1.language === "cpp")
    {
      const a = obj1.sourceReference?.symbol, b = obj2.sourceReference?.symbol;
      if (!a || !b || a.name !== b.name || a.kind !== b.kind
          || !this.rangesEqual(a.selection, b.selection)) return false;
    }
    const start1 = obj1.totalRange?.[0], start2 = obj2.totalRange?.[0];
    return !!start1 && !!start2
      && start1.line === start2.line && start1.character === start2.character;
  }

  static isRawSource(model)
  {
    const symbol = model?.sourceReference?.symbol;
    return symbol?.name === "<source>" && symbol.kind === 0 && symbol.path === null;
  }

  static rangesEqual(a, b)
  {
    return !!a && !!b && a.length === 2 && b.length === 2
      && a.every((position, index) => position.line === b[index].line
        && position.character === b[index].character);
  }

  static isSameOccurrence(model, anchor)
  {
    return !!anchor && model.uri === anchor.uri
      && this.rangesEqual(model.sourceReference?.symbol?.selection, anchor.range);
  }

  // ------------------------------------------------------

  static debugString(self){
    return ("\n" +
    "  displayText:   " + self.displayText + "\n" +
    "  class type: " + self.CLASS_TYPE + "\n" +
    "  uri     :   " + self.uri + "\n" +
    "  range:      " + JSON.stringify(self.totalRange) + "\n" +
    "\n");

  }

  // ------------------------------------------------------
  static getFilename(self){
    return self.uri;
  }
  // ------------------------------------------------------
  static getPosStart(self){
    return self.definitionPosition ?? self.displayTextRange[0];
  }
  // ------------------------------------------------------
  static getPosEnd(self){
    return self.displayTextRange[1];
  }
  // ------------------------------------------------------

  // ------------------------------------------------------
}
