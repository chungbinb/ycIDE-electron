#include "../include/yc_edatastructure.hpp"
#include <algorithm>
#include <limits>
namespace ycds {
thread_local Text reason;
bool check(bool ok,const wchar_t* msg){reason=ok?L"":msg;return ok;}
bool Node::put(const Text& k,Value v,bool edit) {
    if(!check(!k.empty() && bool(props.count(k))==edit,edit?L"属性不存在":L"属性名为空或已存在")) return false;
    props[k]=std::move(v);return true;
}
bool Node::type(const Text& k,int& kind) const {
    auto i=props.find(k);
    if(!check(i!=props.end())) return false;
    kind=int(i->second.index());return true;
}
std::vector<Text> Node::names() const {
    std::vector<Text> r;
    for(auto& p:props) r.push_back(p.first);
    return r;
}
std::vector<Bytes> Table::keys() const {
    std::vector<Bytes> r;
    for(auto& p:nodes) r.push_back(p.first);
    return r;
}
bool Sequence::take(Node& out,bool stack,bool pop){
    if(!check(!nodes.empty(),L"容器为空")) return false;
    out=stack?nodes.back():nodes.front();
    if(pop){if(stack) nodes.pop_back();else nodes.pop_front();}
    return true;
}
bool Tree::select(int k){
    if(!check(nodes.count(k))) return false;
    current=k;return true;
}
bool Tree::end(bool last){
    if(!check(!nodes.empty())) return false;
    return select(last?nodes.rbegin()->first:nodes.begin()->first);
}
bool Tree::step(bool forward){
    auto i=nodes.find(current);
    if(i==nodes.end() || (!forward && i==nodes.begin())) return check(false);
    if(forward) ++i; else --i;
    return i!=nodes.end()?select(i->first):check(false);
}
// mode 0 有序链表，1 二叉搜索树，2 多叉树。键值不依赖存储地址。
bool Tree::insert(Node data,int k,int mode){
    if(k==-1) {
        if(!nodes.empty() && nodes.rbegin()->first==INT_MAX) return check(false,L"键值溢出");
        k=nodes.empty()?0:nodes.rbegin()->first+1;
    }
    if(!check(k>=0 && !nodes.count(k),L"键值为负或重复")) return false;
    Entry item{std::move(data)};
    if(nodes.empty()) root=current=k;
    else if(mode==1) {
        int p=root;
        for(;;){
            auto& e=nodes.at(p);
            auto& next=k<p?e.left:e.right;
            if(next<0){next=k;item.parent=p;break;}
            p=next;
        }
    } else if(mode==2){
        item.parent=current;
        nodes.at(current).children.push_back(k);
    }
    nodes.emplace(k,std::move(item));
    if(!mode) current=k;
    return true;
}
bool Tree::key(int& k) const {
    if(!check(nodes.count(current))) return false;
    k=current;return true;
}
bool Tree::fetch(Node& out,int k) const {
    if(!check(nodes.count(k))) return false;
    out=nodes.at(k).data;return true;
}
bool Tree::modify(Node n,int k){
    if(!check(nodes.count(k))) return false;
    nodes.at(k).data=std::move(n);return true;
}
int Tree::depth() const {
    int d=0;
    std::deque<std::pair<int,int>> q;
    if(root>=0) q.emplace_back(root,1);
    while(!q.empty()){
        auto [key,level]=q.front();q.pop_front();
        auto& e=nodes.at(key);d=level;
        for(int child:{e.left,e.right}) if(child>=0) q.emplace_back(child,level+1);
        for(int child:e.children) if(child>=0) q.emplace_back(child,level+1);
    }
    return d;
}
int Tree::index() const {
    if(!nodes.count(current)) return -1;
    int p=nodes.at(current).parent;
    if(p<0) return -1;
    auto& c=nodes.at(p).children;
    return int(std::find(c.begin(),c.end(),current)-c.begin());
}
int Tree::count() const {return nodes.count(current)?int(nodes.at(current).children.size()):0;}
bool Tree::move(int which){
    if(!check(nodes.count(current))) return false;
    auto& e=nodes.at(current);
    if(which==0) return select(e.parent);
    if(which==1) return select(e.left);
    if(which==2) return select(e.right);
    if(which==3) return select(e.children.empty()?-1:e.children.front());
    if(e.parent<0) return check(false);
    auto& children=nodes.at(e.parent).children;
    size_t i=index()+1;
    return select(i<children.size()?children[i]:-1);
}
bool Tree::remove(int k,bool subtree,int mode){
    if(!check(nodes.count(k))) return false;
    if(!mode){
        auto next=nodes.erase(nodes.find(k));
        if(current==k) current=nodes.empty()?-1:next==nodes.end()?nodes.rbegin()->first:next->first;
        return true;
    }
    Entry& e=nodes.at(k);
    int p=e.parent;
    if(mode==2){
        if(!subtree && !e.children.empty()) return check(false,L"当前节点仍有子节点");
        if(p<0) return clear();
        auto& children=nodes.at(p).children;
        children.erase(std::find(children.begin(),children.end(),k));
    } else {
        int successor=-1;
        if(!subtree){
            successor=e.left>=0?e.left:e.right;
            if(e.left>=0 && e.right>=0){
                // 提升左子树中键最大的节点，同时接回它原来的左子树。
                while(nodes.at(successor).right>=0) successor=nodes.at(successor).right;
                auto& pred=nodes.at(successor);
                if(successor!=e.left){
                    nodes.at(pred.parent).right=pred.left;
                    if(pred.left>=0)nodes.at(pred.left).parent=pred.parent;
                    pred.left=e.left;
                    nodes.at(e.left).parent=successor;
                }
                pred.right=e.right;
                nodes.at(e.right).parent=successor;
            }
            if(successor>=0) nodes.at(successor).parent=p;
        }
        if(p<0) root=successor;
        else {
            auto& parent=nodes.at(p);
            (parent.left==k?parent.left:parent.right)=successor;
        }
    }
    std::vector<int> todo{k};
    while(!todo.empty()){
        auto key=todo.back();todo.pop_back();
        auto& node=nodes.at(key);
        if(subtree){
            for(int c:{node.left,node.right}) if(c>=0) todo.push_back(c);
            todo.insert(todo.end(),node.children.begin(),node.children.end());
        }
        nodes.erase(key);
    }
    current=root;return true;
}
}
