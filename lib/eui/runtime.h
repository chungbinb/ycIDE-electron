#pragma once
#include "eui_neo.h"
#include <GLFW/glfw3.h>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace yc_eui {
struct Control {
    std::string name, type, text, radioGroup, nativeText;
    float left = 0, top = 0, width = 120, height = 36;
    int value = 0;
    int minimum = 0, maximum = 100;
    bool visible = true, disabled = false, multiline = false, checked = false;
    void* nativeWindow = nullptr;
    int nativeId = 0;
    std::function<void()> event;
    std::function<void()> initialize, dispose;
    void* nativeBitmap = nullptr;
};
struct Form {
    std::string name, title;
    int width = 640, height = 480;
    bool dark = false, created = false;
    std::vector<Control> controls;
    std::function<void()> onCreated;
    struct Caption {
        bool controlBox = true;
        bool minimize = true, maximize = true, close = true;
        bool disableMinimize = false, disableMaximize = false, disableClose = false;

        int count() const { return controlBox ? minimize + maximize + close : 0; }
    } caption;
    struct Options {
        int left = 0, top = 0, border = 2, shape = 0, cornerRadius = 20, backgroundColor = 0;
        int backgroundMode = 0, cursor = 0, startPosition = 0;
        bool visible = true, disabled = false, movable = true, enterAsTab = false, escClose = false;
        bool showInTaskbar = true, dragMove = false, topmost = false, keepCaptionActive = false;
        std::string tag, backgroundImage, iconImage;
        std::string helpFile;
        int helpContext = 0;
        bool f1Help = false;

        bool toolWindow() const { return border == 4 || border == 5; }
        bool resizable() const { return border == 2 || border == 5; }
    } options;
    GLFWwindow* handle = nullptr;
    void* nativeWindow = nullptr;
    bool pending = false;
    float windowScale = 1;
    bool modal = false;
    Form* owner = nullptr;
    void* nativeIcon = nullptr;
    std::shared_ptr<core::render::ImageStream> iconStream, backgroundStream;
    int backgroundPixelWidth = 0, backgroundPixelHeight = 0;
};
std::vector<Form>& forms();
void composeForm(std::size_t index, eui::Ui& ui, const eui::Screen& screen);
[[noreturn]] void fail(const std::string& message);
bool isOpen(Form& form);
int outerHeight(const Form& form);
}
