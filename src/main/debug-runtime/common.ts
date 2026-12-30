export function generateCommonDebugRuntimeCode(stepping = false): string {
  let result = ''
  if (!stepping) result += 'static long long g_yc_dbg_resume_token = 0;\n'
  else result += `
inline long long g_yc_dbg_resume_token = 0;
inline int yc_dbg_depth = 0, yc_dbg_origin = 0;
inline bool yc_dbg_waiting = false;
struct yc_dbg_frame {
    static inline yc_dbg_frame* top = nullptr;
    yc_dbg_frame* parent;
    const char *name, *file;
    int line = 0;
    yc_dbg_frame(const char* n, const char* f): parent(top), name(n), file(f) { top = this; ++yc_dbg_depth; }
    ~yc_dbg_frame() { top = parent; --yc_dbg_depth; }
    void print() {
        for (auto p = this; p; p = p->parent)
            printf("__YCDBG_FRAME__|%s|%s|%d\\n", p->name, p->file, p->line);
    }
};
static bool yc_dbg_manual() {
#ifdef _WIN32
    static DWORD tick = 0;
    DWORD now = GetTickCount();
    if (tick == now) return false;
    tick = now;
    const wchar_t* path = _wgetenv(L"YCIDE_PAUSE_FILE");
    return path && GetFileAttributesW(path) != INVALID_FILE_ATTRIBUTES;
#else
    static unsigned count = 0;
    if (++count % 256) return false;
    const char* path = getenv("YCIDE_PAUSE_FILE");
    FILE* marker = path ? fopen(path, "rb") : nullptr;
    if (!marker) return false;
    fclose(marker);
    return true;
#endif
}
static bool yc_dbg_should_stop(bool breakpoint) {
    if (yc_dbg_waiting) return false;
    int mode = int(g_yc_dbg_resume_token & 3);
    if (!breakpoint && !yc_dbg_manual() && mode != 1 && !(mode == 2 && yc_dbg_depth <= yc_dbg_origin)
        && !(mode == 3 && yc_dbg_depth < yc_dbg_origin)) return false;
    yc_dbg_origin = yc_dbg_depth;
    return true;
}
struct yc_dbg_pause {
    yc_dbg_pause() { yc_dbg_waiting = true; }
    ~yc_dbg_pause() { yc_dbg_waiting = false; }
};
`
  result += 'static void yc_dbg_break_begin(const char* fileName, int lineNo) {\n'
  result += '    printf("__YCDBG_BREAK_BEGIN__|%s|%d\\n", fileName ? fileName : "", lineNo);\n'
  result += '    fflush(stdout);\n'
  result += '}\n\n'
  result += 'static void yc_dbg_break_end(void) {\n'
  result += '    printf("__YCDBG_BREAK_END__\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n\n'
  result += 'static void yc_dbg_emit_var_prefix(const char* name, const char* type) {\n'
  result += '    printf("__YCDBG_VAR__|%s|%s|", name ? name : "", type ? type : "");\n'
  result += '}\n\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, const wchar_t* value) {\n'
  result += '    yc_dbg_emit_var_prefix(name, type);\n'
  result += '    yc_debug_line_part(value ? value : L"");\n'
  result += '    printf("\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, wchar_t* value) {\n'
  result += '    yc_dbg_emit_var(name, type, (const wchar_t*)value);\n'
  result += '}\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, const char* value) {\n'
  result += '    yc_dbg_emit_var_prefix(name, type);\n'
  result += '    yc_debug_line_part(value ? value : "");\n'
  result += '    printf("\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, char* value) {\n'
  result += '    yc_dbg_emit_var(name, type, (const char*)value);\n'
  result += '}\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, const YC_BIN& value) {\n'
  result += '    yc_dbg_emit_var_prefix(name, type);\n'
  result += '    yc_debug_line_part(value);\n'
  result += '    printf("\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, float value) {\n'
  result += '    yc_dbg_emit_var_prefix(name, type);\n'
  result += '    yc_debug_line_part(value);\n'
  result += '    printf("\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n'
  result += 'static void yc_dbg_emit_var(const char* name, const char* type, double value) {\n'
  result += '    yc_dbg_emit_var_prefix(name, type);\n'
  result += '    yc_debug_line_part(value);\n'
  result += '    printf("\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n'
  result += 'template <typename T> static void yc_dbg_emit_var(const char* name, const char* type, T value) {\n'
  result += '    yc_dbg_emit_var_prefix(name, type);\n'
  result += '    yc_debug_line_part(value);\n'
  result += '    printf("\\n");\n'
  result += '    fflush(stdout);\n'
  result += '}\n\n'
  if (stepping) result += `
static void yc_dbg_emit_var(const char* name, const char* type, const YC_TEXT& value) {
    yc_dbg_emit_var(name, type, value.c_str());
}
`
  return result
}
