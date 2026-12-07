// Small standard-library JSON reader for the committed UTF-8 oracle files.
// Numbers retain their original decimal spelling (rational strings use n/d).
#pragma once
#include <cctype>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <map>
#include <stdexcept>
#include <string>
#include <variant>
#include <vector>

namespace oracle {
    struct Number {
        std::string text;
    };
    struct Json {
        using Array = std::vector<Json>;
        using Object = std::map<std::string, Json>;
        std::variant<std::nullptr_t, bool, Number, std::string, Array, Object> value;
        const Object &object() const { return std::get<Object>(value); }
        const Array &array() const { return std::get<Array>(value); }
        const std::string &text() const { return std::get<std::string>(value); }
        const Json &at(const std::string &name) const {
            const auto it = object().find(name);
            if(it == object().end()) throw std::runtime_error("missing JSON field " + name);
            return it->second;
        }
        bool has(const std::string &name) const { return object().count(name) != 0; }
        bool null() const { return std::holds_alternative<std::nullptr_t>(value); }
        long long integer() const {
            const auto &s = std::get<Number>(value).text;
            std::size_t used;
            auto n = std::stoll(s, &used);
            if(used != s.size()) throw std::runtime_error("expected an integer: " + s);
            return n;
        }
        double fraction() const {
            const auto &s = std::holds_alternative<Number>(value) ? std::get<Number>(value).text : text();
            auto decimal = [](const std::string &str) {
                std::size_t used;
                const double v = std::stod(str, &used);
                if(used != str.size() || !std::isfinite(v)) throw std::runtime_error("bad number " + str);
                return v;
            };
            const auto i = s.find('/');
            double v = decimal(s.substr(0, i));
            if(i != std::string::npos) v /= decimal(s.substr(i + 1));
            if(!std::isfinite(v)) throw std::runtime_error("bad fraction " + s);
            return v;
        }
    };

    class Reader {
        std::string src;
        std::size_t pos = 0;
        [[noreturn]] void error(const std::string &why) const { throw std::runtime_error("JSON byte " + std::to_string(pos) + ": " + why); }
        char peek() const { return pos < src.size() ? src[pos] : '\0'; }
        void whitespace() {
            while(pos < src.size() && std::isspace(static_cast<unsigned char>(peek()))) ++pos;
        }
        bool take(char c) {
            if(peek() != c) return false;
            ++pos;
            return true;
        }
        void expect(char c) {
            if(!take(c)) error(std::string("expected ") + c);
        }
        void literal(const char *s) {
            while(*s) expect(*s++);
        }
        int hex4() {
            int code = 0;
            for(int i = 0; i < 4; ++i) {
                char c = peek();
                int digit = c >= '0' && c <= '9' ? c - '0' : c >= 'A' && c <= 'F' ? c - 'A' + 10 : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1;
                if(digit < 0) error("invalid unicode escape");
                code = code * 16 + digit;
                ++pos;
            }
            return code;
        }
        void unicode(std::string &out) {
            int c = hex4();
            if(c >= 0xd800 && c <= 0xdbff) {
                literal("\\u");
                int low = hex4();
                if(low < 0xdc00 || low > 0xdfff) error("invalid surrogate pair");
                c = 0x10000 + ((c - 0xd800) << 10) + low - 0xdc00;
            } else if(c >= 0xdc00 && c <= 0xdfff) error("unpaired surrogate");
            if(c < 0x80) out += char(c);
            else {
                if(c >= 0x10000) {
                    out += char(0xf0 | (c >> 18));
                    out += char(0x80 | ((c >> 12) & 63));
                } else if(c >= 0x800) out += char(0xe0 | (c >> 12));
                else {
                    out += char(0xc0 | (c >> 6));
                    out += char(0x80 | (c & 63));
                    return;
                }
                out += char(0x80 | ((c >> 6) & 63));
                out += char(0x80 | (c & 63));
            }
        }
        std::string string() {
            expect('"');
            std::string result;
            while(!take('"')) {
                if(pos == src.size() || static_cast<unsigned char>(peek()) < 32) error("unterminated string");
                char c = src[pos++];
                if(c != '\\') {
                    result += c;
                    continue;
                }
                if(pos == src.size()) error("unclosed escape");
                switch(char e = src[pos++]) {
                case '"':
                case '\\':
                case '/': result += e; break;
                case 'b': result += '\b'; break;
                case 'f': result += '\f'; break;
                case 'n': result += '\n'; break;
                case 'r': result += '\r'; break;
                case 't': result += '\t'; break;
                case 'u': unicode(result); break;
                default: error("unknown escape");
                }
            }
            return result;
        }
        bool digit() const { return peek() >= '0' && peek() <= '9'; }
        void digits() {
            if(!digit()) error("expected decimal digit");
            while(digit()) ++pos;
        }
        Json number() {
            const auto start = pos;
            take('-');
            if(!take('0')) digits();
            if(take('.')) digits();
            if(take('e') || take('E')) {
                if(!take('+')) take('-');
                digits();
            }
            return Json{Number{src.substr(start, pos - start)}};
        }
        Json item() {
            whitespace();
            switch(peek()) {
            case '"': return Json{string()};
            case 'n': literal("null"); return Json{nullptr};
            case 't': literal("true"); return Json{true};
            case 'f': literal("false"); return Json{false};
            case '[': {
                ++pos;
                whitespace();
                Json::Array a;
                if(!take(']')) {
                    do {
                        a.push_back(item());
                        whitespace();
                    } while(take(','));
                    expect(']');
                }
                return Json{std::move(a)};
            }
            case '{': {
                ++pos;
                whitespace();
                Json::Object o;
                if(!take('}')) {
                    do {
                        whitespace();
                        auto key = string();
                        whitespace();
                        expect(':');
                        if(!o.emplace(key, item()).second) error("duplicate key " + key);
                        whitespace();
                    } while(take(','));
                    expect('}');
                }
                return Json{std::move(o)};
            }
            default: return number();
            }
        }

      public:
        explicit Reader(std::string data): src(std::move(data)) {}
        Json parse() {
            Json result = item();
            whitespace();
            if(pos != src.size()) error("trailing input");
            return result;
        }
    };

    inline Json load(const std::filesystem::path &path) {
        std::ifstream file(path, std::ios::binary);
        if(!file) throw std::runtime_error("cannot open " + path.string());
        try {
            return Reader(std::string(std::istreambuf_iterator<char>(file), {})).parse();
        } catch(const std::exception &e) { throw std::runtime_error(path.string() + ": " + e.what()); }
    }
}
