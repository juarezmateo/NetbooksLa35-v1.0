import sys, copy
sys.path.insert(0, r"C:\Users\Alumno\Documents\NetbooksLa35 casi alpha\database")
import config_mysql, persistencia_mysql
from collections import Counter
cfg=config_mysql.cargar_config()
db=persistencia_mysql.leer_db_json(cfg)
keep = {13,14,19,20,21,22,24,25,26,27,28,29,30,31}
db['carros']=[c for c in db['carros'] if c['id'] in keep]
keep_nbs=set(n['id'] for n in db['notebooks'] if n['carro'] in keep)
db['notebooks']=[n for n in db['notebooks'] if n['carro'] in keep]
new_prestamos=[]
removed_loan_ids=[]
for p in db.get('prestamos',[]):
    items=[it for it in p.get('items',[]) if it.get('notebookId') in keep_nbs]
    new_avisos=[]
    for a in p.get('avisos',[]) or []:
        a2=copy.deepcopy(a)
        if isinstance(a2.get('notebookIds'), list):
            a2['notebookIds']=[x for x in a2['notebookIds'] if x in keep_nbs]
        new_avisos.append(a2)
    p['avisos']=new_avisos
    p['items']=items
    if not items:
        removed_loan_ids.append(p.get('id'))
        continue
    carros=sorted(set(it.get('carro') for it in items if it.get('carro') is not None))
    if carros:
        p['carro']=carros[0]
    any_pending=any(not it.get('devuelta') for it in items)
    p['estado']='pendiente' if any_pending else 'devuelto'
    if any_pending:
        p['fechaDevolucion']=None
    else:
        fechas=[it.get('fechaDevolucion') for it in items if it.get('fechaDevolucion')]
        if fechas: p['fechaDevolucion']=max(fechas)
    new_prestamos.append(p)
db['prestamos']=new_prestamos
before_danos=len(db.get('danios',[]))
db['danios']=[d for d in db.get('danios',[]) if d.get('notebookId') in keep_nbs]

referenced=set()
for p in db['prestamos']:
    for it in p.get('items',[]):
        referenced.add(it.get('notebookId'))
for d in db.get('danios',[]):
    referenced.add(d.get('notebookId'))

desired = {13:30,14:30,19:30,20:30,21:30,22:30,24:30,25:30,26:30,27:30,28:30,29:30,30:32,31:32}
by_carro={}
for n in db['notebooks']:
    by_carro.setdefault(n['carro'],[]).append(n)
new_notebooks=[]
for cid in sorted(desired.keys()):
    existing=sorted(by_carro.get(cid,[]), key=lambda x:(x.get('numero',999), x.get('id','')))
    want=desired[cid]
    must_keep=[n for n in existing if n['id'] in referenced]
    others=[n for n in existing if n['id'] not in referenced]
    kept=(must_keep + others)[:max(want, len(must_keep))]
    used_nums=set(); used_ids=set()
    for n in kept:
        used_nums.add(n.get('numero')); used_ids.add(n['id'])
        new_notebooks.append(n)
    num=1
    while len([x for x in new_notebooks if x['carro']==cid]) < want:
        while num in used_nums: num+=1
        nid=f"C{cid}-NB{str(num).zfill(2)}"
        if nid in used_ids:
            num+=1; continue
        new_notebooks.append({'id':nid,'carro':cid,'numero':num,'estado':'disponible','prestamoActivo':None})
        used_nums.add(num); used_ids.add(nid); num+=1
db['notebooks']=new_notebooks

active_by_nb={}
for p in db['prestamos']:
    for it in p.get('items',[]):
        if not it.get('devuelta'):
            active_by_nb[it['notebookId']]=p['id']
for n in db['notebooks']:
    n['prestamoActivo']=active_by_nb.get(n['id'])
    n['estado']='prestada' if n['prestamoActivo'] else 'disponible'

existing_ids={c['id'] for c in db['carros']}
for cid in sorted(desired.keys()):
    if cid not in existing_ids:
        db['carros'].append({'id':cid,'nombre':f'Carro {cid}'})
db['carros']=sorted(db['carros'], key=lambda c:c['id'])

res=persistencia_mysql.reemplazar_db_json(cfg, db, restaurar=False)
print('RESULT', res)
print('removed_loan_ids', removed_loan_ids)
print('danos_before', before_danos, 'after', len(db['danios']))
print('carros', [c['id'] for c in db['carros']])
cc=Counter(n['carro'] for n in db['notebooks'])
for cid in sorted(desired.keys()):
    print('carro', cid, 'count', cc[cid])
