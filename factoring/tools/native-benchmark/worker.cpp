// Persistent native routing worker. Assignment and streamed reports remain in JavaScript.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <vector>
#include <sys/resource.h>
using namespace std;
template<class T>T read(istream& f){T v;f.read(reinterpret_cast<char*>(&v),sizeof(v));if(!f)throw runtime_error("Truncated input");return v;}
template<class T>vector<T> readArray(istream& f,size_t n){vector<T> v(n);f.read(reinterpret_cast<char*>(v.data()),n*sizeof(T));if(!f)throw runtime_error("Truncated array");return v;}
struct Label{double time,extra,fare;int previous,trip,from,to;};
int main(int argc,char**argv){try{
 if(argc!=1)throw runtime_error("Native worker accepts binary stdin only"); auto& f=cin;
 auto n=read<uint32_t>(f),nt=read<uint32_t>(f),ns=read<uint32_t>(f),np=read<uint32_t>(f);
 auto trip=readArray<uint32_t>(f,n),index=readArray<uint32_t>(f,n),pool=readArray<uint32_t>(f,n),from=readArray<uint32_t>(f,n),to=readArray<uint32_t>(f,n);
 auto dep=readArray<double>(f,n),arr=readArray<double>(f,n),fare=readArray<double>(f,n),minutes=readArray<double>(f,n),seats=readArray<double>(f,np);
 cout<<setprecision(17);
 while(f.peek()!=char_traits<char>::eof()){
  auto origin=read<uint32_t>(f);double time=read<double>(f),penalty=read<double>(f);auto limit=read<uint32_t>(f);double transfer=read<double>(f),crowding=read<double>(f);auto used=readArray<double>(f,np);
  if(origin>=ns)throw runtime_error("Invalid origin");
  auto start=chrono::steady_clock::now();
  vector<Label> arena;arena.reserve(n+1);arena.push_back({time,0,0,-1,-1,0,0});
  vector<vector<int>> labels(ns);vector<int> best(ns,-1),aboard(nt,-1);labels[origin].push_back(0);best[origin]=0;
  uint32_t generated=1;bool limited=false;
  auto begin=lower_bound(dep.begin(),dep.end(),time)-dep.begin();
  for(size_t c=begin;c<n;c++){
   auto tid=trip[c],idx=index[c],p=pool[c];if(used[p]>=seats[p]){aboard[tid]=-1;continue;}
   int choice=aboard[tid];if(choice>=0&&arena[choice].to!=int(idx))choice=-1;bool boarding=false;
   for(int id:labels[from[c]]){const auto& l=arena[id];if(l.time+(l.trip>=0?transfer:0)>dep[c])continue;if(choice<0||l.extra<arena[choice].extra){choice=id;boarding=true;}}
   if(choice<0)continue;const auto chosen=arena[choice];
   double crowd=minutes[c]*crowding*used[p]/seats[p];
   Label next{arr[c],chosen.extra+fare[c]*penalty+crowd,chosen.fare+fare[c],boarding?choice:chosen.previous,int(tid),boarding?int(idx):chosen.from,int(idx+1)};
   int id=arena.size();arena.push_back(next);aboard[tid]=id;auto dest=to[c];int old=best[dest];
   if(old<0||(next.time-time)/60+next.extra<(arena[old].time-time)/60+arena[old].extra)best[dest]=id;
   auto& at=labels[dest];bool dominated=false;for(int k:at){if(arena[k].time<=arr[c]&&arena[k].extra<=next.extra){dominated=true;break;}}
   if(dominated)continue;if(++generated>limit){limited=true;break;}
   size_t w=0;for(int k:at){if(!(arr[c]<=arena[k].time&&next.extra<=arena[k].extra))at[w++]=k;}at.resize(w);at.push_back(id);
  }
  double seconds=chrono::duration<double>(chrono::steady_clock::now()-start).count();
  cout<<"{\"seconds\":"<<seconds<<",\"generatedLabels\":"<<generated<<",\"status\":\""<<(limited?"search-limit":"complete")<<"\",\"rows\":[";
  bool first=true;if(!limited)for(uint32_t station=0;station<ns;station++)if(best[station]>=0){
   if(!first)cout<<',';first=false;auto l=arena[best[station]];
   cout<<'['<<station<<','<<l.time<<','<<l.extra<<','<<l.fare<<",[";
   vector<Label> legs;int id=best[station];while(id>=0&&arena[id].trip>=0){legs.push_back(arena[id]);id=arena[id].previous;}
   reverse(legs.begin(),legs.end());for(size_t k=0;k<legs.size();k++){if(k)cout<<',';cout<<'['<<legs[k].trip<<','<<legs[k].from<<','<<legs[k].to<<']';}cout<<"]]";
  }
  rusage usage{};getrusage(RUSAGE_SELF,&usage);cout<<"],\"maxRSSMiB\":"<<usage.ru_maxrss/1024.0<<"}\n"<<flush;
 }
}catch(const exception&e){cerr<<e.what()<<'\n';return 1;}}
