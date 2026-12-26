// 截图辅助：列出屏幕上的所有窗口（含无边框窗口）。
// 用法：./wc-listwin2 [ownerNameFilter]
// 输出：id \t owner \t title \t x,y,w,h \t layer
import Cocoa
import CoreGraphics

let filter = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : ""
let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
guard let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] else {
  FileHandle.standardError.write("wc-listwin2: failed to enumerate windows\n".data(using: .utf8)!)
  exit(1)
}
for w in list {
  let id = w[kCGWindowNumber as String] as? Int ?? -1
  let owner = w[kCGWindowOwnerName as String] as? String ?? ""
  if !filter.isEmpty && !owner.contains(filter) { continue }
  let name = w[kCGWindowName as String] as? String ?? ""
  let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
  let x = b["X"] as? Int ?? 0
  let y = b["Y"] as? Int ?? 0
  let ww = b["Width"] as? Int ?? 0
  let hh = b["Height"] as? Int ?? 0
  let layer = w[kCGWindowLayer as String] as? Int ?? -1
  print("\(id)\t\(owner)\t\(name)\t\(x),\(y),\(ww),\(hh)\t\(layer)")
}
